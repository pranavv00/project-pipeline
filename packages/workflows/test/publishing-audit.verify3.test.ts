// Third verification pass: publishing timers, loops, holds, crash recovery, and DB brand checks.
// https://vitest.dev/api/
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { Client } from "@temporalio/client";
import { HOUR, MINUTE, ManualClock, type BrandId, type VideoId } from "@studio/core";
import {
  DEMO_BRAND_ID,
  ensureAccount,
  getAccount,
  getVideo,
  listPublications,
  setPublishingPaused,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { arrival, fixture } from "@studio/publisher/simulation";
import { createRuntime, runPublishing, type Runtime } from "../src/index";
import { dispatchPublishing } from "../src/temporal/publishing-dispatch";

let db: Db;
let rt: Runtime;
let dir: string;
let size: number;
let id: VideoId;
const clock = new ManualClock("2026-12-01T00:00:00Z");
const start = +clock.now();
const wake = (at: number) => {
  clock.set(new Date(at));
  return Promise.resolve(true);
};

beforeAll(async () => {
  db = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "pub-audit-v3-"));
  size = await fixture(dir);
});
beforeEach(async () => {
  await db.exec(
    "TRUNCATE videos, accounts, quota_ledger, alerts, publishing_waits, media_owners CASCADE",
  );
  clock.set(new Date(start));
  await setPublishingPaused(db, false, clock.now());
  rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
  id = await arrival(db, clock, size);
});
afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

it("respects the kill switch flipped ON while a publishing timer is queued", async () => {
  let flipped = false;
  const result = await runPublishing(rt, id, async (at) => {
    if (!flipped) {
      flipped = true;
      await setPublishingPaused(db, true, clock.now());
    }
    clock.set(new Date(at));
    return true;
  });
  expect(result.paused).toBe(true);
  expect(result.state).toBe("scheduled");
  expect(rt.publisher.fake!.youtube.calls).toEqual([]);
  expect(rt.publisher.fake!.instagram.calls).toEqual([]);
  expect((await listPublications(db, id)).map((p) => p.status_reason)).toEqual([
    "paused",
    "paused",
  ]);
});

it("does not loop against a paused account after an auth error across repeated dispatch ticks", async () => {
  const fake = rt.publisher.fake!;
  fake.youtube.script.push("auth");
  await runPublishing(rt, id, wake);
  const yt = (await listPublications(db, id))[0]!;
  expect((await getAccount(db, yt.account_id)).status).toBe("paused");
  const sendsAfterFirst = fake.youtube.calls.filter((c) => c === "send").length;
  expect(sendsAfterFirst).toBe(1);

  const started: string[] = [];
  const client = {
    workflow: {
      start: (_t: string, o: { workflowId: string }) => {
        started.push(o.workflowId);
        return Promise.resolve({ signal: () => Promise.resolve() });
      },
      getHandle: () => ({ signal: () => Promise.resolve() }),
    },
  } as unknown as Client;

  for (let i = 1; i <= 5; i++) {
    clock.set(new Date(+clock.now() + 10 * MINUTE));
    await dispatchPublishing(client, rt);
    await rt.publisher.tick();
  }
  expect(started).toEqual([]);
  expect(fake.youtube.calls.filter((c) => c === "send").length).toBe(1);
});

it("does not loop on a quota-moved upload across repeated ticks before the new slot", async () => {
  const fake = rt.publisher.fake!;
  fake.youtube.script.push("quota");
  await runPublishing(rt, id, wake);
  const yt = (await listPublications(db, id)).find((p) => p.platform === "youtube")!;
  expect(yt.slot_kind).toBe("quota");
  expect(fake.youtube.calls.filter((c) => c === "send").length).toBe(1);
  for (let i = 0; i < 10; i++) {
    clock.set(new Date(+clock.now() + 30 * MINUTE));
    if (+clock.now() >= +yt.slot_at - 30 * MINUTE) break;
    await rt.publisher.tick();
  }
  expect(fake.youtube.calls.filter((c) => c === "send").length).toBe(1);
});

it("re-looks up a held unknown publication even after the peer platform made the video published", async () => {
  const fake = rt.publisher.fake!;
  fake.youtube.script.push("timeout_absent");
  const first = await runPublishing(rt, id, wake);
  expect(first.state).toBe("published");
  expect(first.destinations[0]).toMatchObject({ status: "held", reason: "unknown" });
  expect(first.destinations[1]).toMatchObject({ status: "confirmed" });

  const yt = (await listPublications(db, id)).find((p) => p.platform === "youtube")!;
  const starts: string[] = [];
  const client = {
    workflow: {
      start: (_t: string, o: { workflowId: string }) => {
        starts.push(o.workflowId);
        return Promise.resolve({ signal: () => Promise.resolve() });
      },
      getHandle: () => ({ signal: () => Promise.resolve() }),
    },
  } as unknown as Client;

  clock.set(new Date(+yt.updated_at + 15 * MINUTE));
  await dispatchPublishing(client, rt);
  expect(starts).toEqual(["publishing:" + id]);

  fake.youtube.posts.push({
    account: yt.account_id,
    key: yt.idempotency_key,
    id: "yt-late-arrival",
    at: yt.slot_at,
    visible: true,
  });
  const later = await runPublishing(rt, id, wake);
  expect(later.destinations[0]?.status).toBe("confirmed");
  expect(fake.youtube.calls.filter((c) => c === "send")).toHaveLength(1);
});

it("reconciles a publication stuck in publishing after upload crash without re-uploading", async () => {
  const fake = rt.publisher.fake!;
  await rt.publisher.schedule(id);
  const yt = (await listPublications(db, id)).find((p) => p.platform === "youtube")!;
  // Simulate crash right after platform accepted upload, before receipt() committed.
  await db.query(
    "UPDATE publications SET status='publishing', preparing=false, attempts=1, updated_at=$2 WHERE id=$1",
    [yt.id, clock.now()],
  );
  fake.youtube.posts.push({
    account: yt.account_id,
    key: yt.idempotency_key,
    id: "yt-crash-accepted",
    at: yt.slot_at,
    visible: true,
  });
  clock.set(new Date(+clock.now() + 31 * MINUTE));
  await rt.publisher.tick();
  expect((await listPublications(db, id))[0]?.platform_post_id).toBe("yt-crash-accepted");
  expect(fake.youtube.calls.filter((c) => c === "send")).toHaveLength(0);
  expect(fake.youtube.calls.filter((c) => c === "lookup")).toHaveLength(1);
  expect((await getVideo(db, id))?.state).toBe("scheduled");
});

it("rejects attaching another brand's media_digest to a publication at the database level", async () => {
  const other = (
    await db.query<{ id: BrandId }>(
      `INSERT INTO brands(slug,name,language,profile)
       SELECT 'twin-v3','Twin',language,profile FROM brands WHERE id=$1 RETURNING id`,
      [DEMO_BRAND_ID],
    )
  ).rows[0]!;
  await db.query("INSERT INTO media_owners(digest, brand_id) VALUES ('digest-of-other', $1)", [
    other.id,
  ]);
  const own = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "dry_run");
  await expect(
    db.query(
      `INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,media_digest,mode)
       VALUES ($1,$2,'youtube',$3,$4,'digest-of-other','dry_run')`,
      [id, own.id, id + ":youtube", new Date(start + HOUR)],
    ),
  ).rejects.toThrow(/brand|owner|media/i);
  await rt.publisher.schedule(id);
  await expect(
    db.query("UPDATE publications SET media_digest='digest-of-other' WHERE video_id=$1", [id]),
  ).rejects.toThrow(/media owner/);
});

it("leaves a reconnected destination held when the worker project changes", async () => {
  rt.publisher.fake!.youtube.script.push("auth");
  await runPublishing(rt, id, wake);
  const [youtube] = await listPublications(db, id);
  await db.query("UPDATE accounts SET status='active' WHERE id=$1", [youtube!.account_id]);
  const other = await createRuntime({ GOOGLE_PROJECT_ID: "other" }, { db, clock, store: rt.store });
  const client = {
    workflow: {
      start: () => {
        throw new Error("wrong project dispatched");
      },
    },
  } as unknown as Client;
  await dispatchPublishing(client, other);
  await runPublishing(other, id, wake);
  expect((await listPublications(db, id))[0]?.status_reason).toBe("auth");
  expect(other.publisher.fake!.youtube.calls).toEqual([]);
});
