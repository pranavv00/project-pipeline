// Adversarial checks of publishing through the workflows (third verification pass).
// https://vitest.dev/api/
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { Client } from "@temporalio/client";
import { HOUR, MINUTE, ManualClock, loadConfig, type VideoId } from "@studio/core";
import {
  DEMO_BRAND_ID,
  getAccount,
  getVideo,
  listOpenAlerts,
  listPublications,
  saveArtifact,
  setPublishingPaused,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { reviewedVideo } from "../../publisher/test/reviewed";
import { arrival, fixture } from "../../publisher/src/simulation";
import {
  createPublishingActivities,
  createRuntime,
  decideVideo,
  operatorActions,
  publishVideo,
  runLearning,
  runPublishing,
  withRetries,
  type Runtime,
} from "../src/index";
import { bindPublisher } from "../src/publishing/publisher";
import { dispatchPublishing } from "../src/temporal/publishing-dispatch";

let db: Db, rt: Runtime, dir: string, size: number, id: VideoId;
const clock = new ManualClock("2026-12-01T00:00:00Z");
const start = +clock.now();
const wake = (at: number) => {
  clock.set(new Date(at));
  return Promise.resolve(true);
};

beforeAll(async () => {
  db = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "publishing-v3-"));
  size = await fixture(dir);
});
beforeEach(async () => {
  await db.exec("TRUNCATE videos, accounts, quota_ledger, alerts, publishing_waits CASCADE");
  clock.set(new Date(start));
  await setPublishingPaused(db, false, clock.now());
  rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
  id = await arrival(db, clock, size);
});
afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

// BUG: a per-platform hold on a video whose other platform confirmed is never retried, even after the account is reconnected.
it("delivers a one-sided auth hold once the operator reconnects the account", async () => {
  const fake = rt.publisher.fake!;
  fake.youtube.script.push("auth");
  const first = await runPublishing(rt, id, wake);
  expect(first.state).toBe("published");
  expect(first.detail).toContain("youtube held (auth)");
  expect((await getVideo(db, id))?.stateDetail).toBe(first.detail);
  expect(first.destinations.map((d) => d.reason)).toEqual(["auth", null]);
  const youtube = (await listPublications(db, id))[0]!;
  // The operator reconnects the channel (the same raw update the simulation uses on day 8).
  await db.query("UPDATE accounts SET status='active',status_reason=NULL WHERE id=$1", [
    youtube.account_id,
  ]);
  expect((await getAccount(db, youtube.account_id)).status).toBe("active");
  // No operator command applies: the video is not in needs_human.
  await expect(operatorActions(db, id)).rejects.toThrow("not in needs_human");
  clock.set(new Date(+clock.now() + HOUR));
  await runPublishing(rt, id, wake);
  expect(fake.youtube.posts).toHaveLength(1);
  expect(fake.instagram.posts).toHaveLength(1);
  expect((await getVideo(db, id))?.stateDetail).toBeNull();
});

// BUG: the orchestration never schedules the 15-minute re-lookup for a held "unknown" upload, so a post that lands late is never adopted.
it("adopts an upload that appears on the channel after an inconclusive lookup", async () => {
  const fake = rt.publisher.fake!;
  fake.instagram.script.push("timeout_absent");
  const first = await runPublishing(rt, id, wake);
  expect(first.destinations[1]).toMatchObject({ status: "held", reason: "unknown" });
  const ig = (await listPublications(db, id))[1]!;
  const starts: string[] = [];
  const client = {
    workflow: {
      start: (_type: string, options: { workflowId: string }) => {
        starts.push(options.workflowId);
        return Promise.resolve({});
      },
    },
  } as unknown as Client;
  clock.set(new Date(+ig.updated_at + 15 * MINUTE - 1));
  await dispatchPublishing(client, rt);
  expect(starts).toEqual([]);
  clock.advance(1);
  await dispatchPublishing(client, rt);
  expect(starts).toEqual(["publishing:" + id]);
  // The platform finishes processing and the post becomes findable.
  fake.instagram.posts.push({
    account: ig.account_id,
    key: ig.idempotency_key,
    id: "instagram-late",
    at: ig.slot_at,
    visible: true,
  });
  clock.set(new Date(+clock.now() + HOUR));
  const later = await runPublishing(rt, id, wake);
  expect(later.destinations[1]?.status).toBe("confirmed");
  expect(fake.instagram.calls.filter((c) => c === "send")).toHaveLength(1);
  for (const age of [24, 72, 168]) {
    clock.set(new Date(+ig.slot_at + age * HOUR));
    await runLearning(rt, rt.publisher, DEMO_BRAND_ID, dir);
  }
  expect(
    (await db.query("SELECT * FROM metrics WHERE publication_id=$1", [ig.id])).rows,
  ).toHaveLength(3);
  expect((await getVideo(db, id))?.state).toBe("measured");
});

// BUG: an activity that keeps throwing ends the run with the video still scheduled, no hold and no alert.
it("tells the operator when publishing gives up after its retries", async () => {
  const acts = createPublishingActivities(rt);
  const broken = {
    ...acts,
    advancePublication: () => Promise.reject(new Error("connection reset")),
  };
  await expect(
    publishVideo(withRetries(broken, { attempts: 3, backoffMs: 0 }), id, wake),
  ).rejects.toThrow("connection reset");
  const video = await getVideo(db, id);
  const alerts = await listOpenAlerts(db);
  expect(video?.state === "needs_human" || alerts.length > 0).toBe(true);
});

// BUG: the dispatcher never restarts a scheduled video whose publishing workflow ended (and START_ONCE would refuse it anyway).
it("re-dispatches a scheduled video whose workflow is gone", async () => {
  await rt.publisher.schedule(id);
  expect((await getVideo(db, id))?.state).toBe("scheduled");
  clock.set(new Date(start + 12 * HOUR));
  const started: string[] = [];
  const client = {
    workflow: {
      start: (_type: string, options: { workflowId: string }) => {
        started.push(options.workflowId);
        return Promise.resolve({ signal: () => Promise.resolve() });
      },
      getHandle: () => ({ signal: () => Promise.resolve() }),
    },
  } as unknown as Client;
  await dispatchPublishing(client, rt);
  expect(started).toContain("publishing:" + id);
});

it("posts once per platform when two runners drive the same video at each due time", async () => {
  const fake = rt.publisher.fake!;
  const stay = () => Promise.resolve(false);
  for (const minute of [0, 750, 780, 795, 900, 925, 930, 945, 1000]) {
    clock.set(new Date(start + minute * MINUTE));
    await Promise.all([runPublishing(rt, id, stay), runPublishing(rt, id, stay)]);
  }
  expect((await getVideo(db, id))?.state).toBe("published");
  expect(fake.youtube.posts).toHaveLength(1);
  expect(fake.instagram.posts).toHaveLength(1);
  expect(fake.youtube.calls.filter((c) => c === "send")).toHaveLength(1);
  expect(fake.instagram.calls.filter((c) => c === "send")).toHaveLength(1);
});

it("never resends an unknown upload when the operator releases the hold", async () => {
  const fake = rt.publisher.fake!;
  fake.youtube.script.push("timeout_absent");
  fake.instagram.script.push("timeout_absent");
  const held = await runPublishing(rt, id, wake);
  expect(held.state).toBe("needs_human");
  expect((await operatorActions(db, id)).targets).toContain("scheduled");
  await decideVideo(db, id, { type: "release", to: "scheduled" }, clock.now());
  clock.set(new Date(+clock.now() + 2 * HOUR));
  await runPublishing(rt, id, wake);
  expect(fake.youtube.calls.filter((c) => c === "send")).toHaveLength(1);
  expect(fake.instagram.calls.filter((c) => c === "send")).toHaveLength(1);
});

it("uploads nothing while the kill switch is on, even at the slot", async () => {
  await rt.publisher.schedule(id);
  await setPublishingPaused(db, true, clock.now());
  for (const minute of [750, 795, 900, 925, 930, 945]) {
    clock.set(new Date(start + minute * MINUTE));
    const result = await runPublishing(rt, id, () => Promise.resolve(false));
    expect(result.state).toBe("scheduled");
  }
  expect(rt.publisher.fake!.youtube.calls).toEqual([]);
  expect(rt.publisher.fake!.instagram.calls).toEqual([]);
  expect((await listPublications(db, id)).map((p) => p.status_reason)).toEqual([
    "paused",
    "paused",
  ]);
});

it("keeps fake adapters when the process says live but the runtime config says dry_run", async () => {
  const previous = process.env.PUBLISH_MODE;
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched++;
    return Promise.reject(new Error("network"));
  };
  process.env.PUBLISH_MODE = "live";
  try {
    // Give the video clearance valid even under the live host's stricter review gate.
    const cleared = await reviewedVideo(db, clock, size, "live");
    const publisher = bindPublisher(db, clock, new DiskStore(dir), loadConfig({}), {});
    expect(publisher.mode).toBe("dry_run");
    expect(publisher.fake).toBeDefined();
    const result = await runPublishing({ db, clock, publisher }, cleared, wake);
    expect(result.state).toBe("published");
    expect(fetched).toBe(0);
    expect((await listPublications(db, cleared)).every((p) => p.mode === "dry_run")).toBe(true);
  } finally {
    globalThis.fetch = realFetch;
    if (previous === undefined) delete process.env.PUBLISH_MODE;
    else process.env.PUBLISH_MODE = previous;
  }
});

it("holds both platforms when the render is replaced after scheduling", async () => {
  await rt.publisher.schedule(id);
  await saveArtifact(db, {
    videoId: id,
    kind: "render",
    variant: "9:16",
    storageKey: "demo.mp4",
    createdBy: "test",
    content: { aspect: "9:16", storageKey: "demo.mp4" },
  });
  const result = await runPublishing(rt, id, wake);
  expect(result.state).toBe("needs_human");
  expect(rt.publisher.fake!.youtube.calls).toEqual([]);
  expect(rt.publisher.fake!.instagram.calls).toEqual([]);
  // A release cannot get past the replaced render either.
  expect((await operatorActions(db, id)).targets).not.toContain("scheduled");
  await expect(
    decideVideo(db, id, { type: "release", to: "scheduled" }, clock.now()),
  ).rejects.toThrow();
});

it.each([
  [
    "GOOGLE_OAUTH_REDIRECT_URI",
    { GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "secret" },
  ],
  ["META_REDIRECT_URI", { META_APP_ID: "id", META_APP_SECRET: "secret" }],
] as const)("requires %s with configured credentials", (name, credentials) => {
  expect(() =>
    bindPublisher(db, clock, new DiskStore(dir), loadConfig({}), { ...credentials, [name]: "  " }),
  ).toThrow(name);
});
