import { randomBytes } from "node:crypto";
import type { Client } from "@temporalio/client";
import { temporalActivities } from "../src/temporal/activities";
import { dispatchPublishing } from "../src/temporal/publishing-dispatch";
import { Fault } from "@studio/publisher";
import { releasePublication } from "../src/publishing/operator";
// https://vitest.dev/api/
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, beforeEach, afterAll, expect, it, vi } from "vitest";
import { DAY, MINUTE, ManualClock, type VideoId } from "@studio/core";
import {
  getAccount,
  listOpenAlerts,
  listPublications,
  saveArtifact,
  setPublishingPaused,
  updateVideoEditorial,
  getBrand,
  DEMO_BRAND_ID,
  ensureAccount,
  type Db,
} from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { arrival, fixture } from "@studio/publisher/simulation";
import {
  createPublishingActivities,
  decideVideo,
  checkAccountHealth,
  createRuntime,
  runPublishing,
  type Runtime,
} from "../src/index";

let db: Db, rt: Runtime, dir: string, size: number, id: VideoId;
const clock = new ManualClock("2026-12-01T00:00:00Z");
const start = +clock.now();
const wake = (at: number) => {
  clock.set(new Date(at));
  return Promise.resolve(true);
};
beforeAll(async () => {
  db = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "publishing-"));
  size = await fixture(dir);
});
beforeEach(async () => {
  await db.exec("TRUNCATE videos, accounts, quota_ledger, alerts CASCADE");
  clock.set(new Date(start));
  await setPublishingPaused(db, false, clock.now());
  rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
  id = await arrival(db, clock, size);
});
afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

it("uses gate, preparation, slot and confirmation timers and refuses duplicate runs", async () => {
  const times: number[] = [];
  const result = await runPublishing(rt, id, (at) => {
    times.push((at - start) / MINUTE);
    return wake(at);
  });
  expect(times).toEqual([750, 780, 795, 900, 925, 930, 945]);
  expect(result.state).toBe("published");
  for (const p of await listPublications(db, id)) {
    expect(+p.confirmed_at!).toBe(+p.slot_at + 15 * MINUTE);
    expect(+p.published_at!).toBe(+p.slot_at);
  }
  expect((await runPublishing(rt, id, wake)).state).toBe("published");
  await createPublishingActivities(rt).advancePublication(id, "youtube");
  expect(rt.publisher.fake!.youtube.posts).toHaveLength(1);
  expect(rt.publisher.fake!.instagram.posts).toHaveLength(1);
  expect(
    (await db.query("SELECT id FROM video_events WHERE event->>'type'='publish_confirmed'")).rows
      .length,
  ).toBe(1);
});
it("adopts a successful timeout and holds an inconclusive lookup without resending", async () => {
  const fake = rt.publisher.fake!;
  fake.youtube.script.push("timeout_made");
  fake.instagram.script.push("timeout_absent");
  const result = await runPublishing(rt, id, wake);
  expect(fake.youtube.calls).toEqual(["send", "lookup", "thumbnail", "public"]);
  expect(fake.instagram.calls.slice(-2)).toEqual(["send", "lookup"]);
  expect(result.destinations.map((d) => d.status)).toEqual(["confirmed", "held"]);
  expect(result.destinations[1]?.reason).toBe("unknown");
  expect(result.state).toBe("published");
});
it("yields a quota move to the next slot without another attempt", async () => {
  const yt = rt.publisher.fake!.youtube;
  yt.script.push("quota");
  const result = await runPublishing(rt, id, wake);
  expect(result.state).toBe("scheduled");
  expect(result.destinations.find((d) => d.platform === "youtube")?.slot).toBe(
    start + DAY + 780 * MINUTE,
  );
  expect(yt.calls).toEqual(["send"]);
  expect(rt.publisher.fake!.instagram.posts).toHaveLength(1);
});
it("holds and alerts on auth failure while the other platform goes public", async () => {
  rt.publisher.fake!.youtube.script.push("auth");
  const result = await runPublishing(rt, id, wake);
  expect(result.state).toBe("published");
  expect(result.destinations.map((d) => d.reason)).toEqual(["auth", null]);
  expect((await getAccount(db, (await listPublications(db, id))[0]!.account_id)).status).toBe(
    "paused",
  );
  expect(await listOpenAlerts(db)).toHaveLength(1);
  expect(rt.publisher.fake!.instagram.posts).toHaveLength(1);
});
it("resumes only after the global switch clears", async () => {
  await setPublishingPaused(db, true, clock.now());
  const result = await runPublishing(rt, id, wake);
  expect(result.destinations.map((d) => d.reason)).toEqual(["paused", "paused"]);
  expect(rt.publisher.fake!.youtube.posts).toHaveLength(0);
  await setPublishingPaused(db, false, clock.now());
  expect((await runPublishing(rt, id, wake)).state).toBe("published");
  expect(rt.publisher.fake!.youtube.posts).toHaveLength(1);
});
it("pauses an unhealthy account and records its check", async () => {
  const account = await ensureAccount(db, DEMO_BRAND_ID, "instagram", "dry_run");
  rt.publisher.fake!.instagram.report.permissions = false;
  expect(await checkAccountHealth(createPublishingActivities(rt))).toEqual([
    { id: account.id, reason: "permissions" },
  ]);
  expect(await getAccount(db, account.id)).toMatchObject({
    status: "paused",
    last_health_check_at: clock.now(),
  });
});
it("checks freshness at the gate including editorial changes after reservation", async () => {
  const result = await runPublishing(rt, id, async (at) => {
    await updateVideoEditorial(db, id, { freshnessDeadline: new Date(at + MINUTE) });
    return wake(at);
  });
  expect(+clock.now()).toBe(start + 750 * MINUTE);
  expect(result.state).toBe("needs_human");
  expect(result.destinations.map((d) => d.reason)).toEqual(["stale", "stale"]);
});
it("holds a replaced package and never uploads without a matching review", async () => {
  await rt.publisher.schedule(id);
  await saveArtifact(db, {
    videoId: id,
    kind: "package",
    createdBy: "test",
    content: { title: "changed" },
  });
  const result = await runPublishing(rt, id, wake);
  expect(result.state).toBe("needs_human");
  expect(result.destinations.map((d) => d.reason)).toEqual(["review", "review"]);
  expect(rt.publisher.fake!.youtube.calls).toEqual([]);
});
it("holds missing evidence before allocating a slot", async () => {
  await saveArtifact(db, { videoId: id, kind: "package", createdBy: "test", content: {} });
  expect(await runPublishing(rt, id, wake)).toMatchObject({
    state: "needs_human",
    detail: "Current review required",
    destinations: [],
  });
  const unreviewed = await createVideoAt(db, "packaged");
  expect((await runPublishing(rt, unreviewed, wake)).destinations).toEqual([]);
});
it("holds both failed preflights with the reasons visible", async () => {
  const result = await runPublishing(rt, await arrival(db, clock, size + 1), wake);
  expect(result.state).toBe("needs_human");
  expect(result.detail).toContain("preflight");
  expect(rt.publisher.fake!.youtube.posts).toHaveLength(0);
});
it("routes only live Instagram through the brand's publisher reader", async () => {
  const brand = (await getBrand(db, DEMO_BRAND_ID))!;
  const discover = vi.spyOn(rt.publisher, "discovery");
  const source = rt.sources.find((s) => s.kind === "instagram")!;
  expect((await source.poll(brand)).length).toBeGreaterThan(0);
  expect(discover).not.toHaveBeenCalled();
  const account = await ensureAccount(db, brand.id, "instagram", "live");
  await db.query("UPDATE accounts SET status='active' WHERE id=$1", [account.id]);
  const read = vi.fn(() => Promise.resolve([]));
  discover.mockReturnValue(read);
  const live = await createRuntime(
    { PUBLISH_MODE: "live" },
    { db, clock, publisher: rt.publisher },
  );
  await live.sources.find((s) => s.kind === "instagram")!.poll(brand);
  expect(discover).toHaveBeenCalledWith(account.id);
  expect(read).toHaveBeenCalledTimes(brand.profile.sources.instagramAccounts.length);
});

it("checks visibility again on release without resending either accepted post", async () => {
  const fake = rt.publisher.fake!;
  fake.youtube.script.push("private");
  fake.instagram.script.push("private");
  const result = await runPublishing(rt, id, wake);
  expect(result.state).toBe("needs_human");
  expect(result.destinations.map((d) => d.reason)).toEqual(["unconfirmed", "unconfirmed"]);
  fake.youtube.posts[0]!.visible = true;
  await decideVideo(db, id, { type: "release", to: "scheduled" }, clock.now());
  expect((await runPublishing(rt, id, wake)).state).toBe("published");
  expect(fake.youtube.posts).toHaveLength(1);
  expect(fake.instagram.posts).toHaveLength(1);
});

it("recovers an abandoned claim by lookup alone", async () => {
  const [row] = await rt.publisher.schedule(id);
  clock.set(row!.slot_at);
  await db.query("UPDATE publications SET status='publishing',updated_at=$2 WHERE id=$1", [
    row!.id,
    clock.now(),
  ]);
  const result = await runPublishing(rt, id, wake);
  expect(rt.publisher.fake!.youtube.calls).toEqual(["lookup"]);
  expect(result.destinations[0]?.reason).toBe("unknown");
  expect(result.state).toBe("published");
});

it.each(["auth", "quota"] as const)(
  "looks up a successful Reels send after a late %s error",
  async (kind) => {
    const fake = rt.publisher.fake!.instagram;
    const send = fake.publish.bind(fake);
    vi.spyOn(fake, "publish").mockImplementationOnce(async (job) => {
      await send(job);
      throw new Fault(kind);
    });
    const [, ig] = await rt.publisher.schedule(id);
    clock.set(ig!.slot_at);
    expect(await rt.publisher.tickOne(ig!.idempotency_key)).toBe(
      kind === "auth" ? "held" : "moved",
    );
    await db.query("UPDATE accounts SET status='active' WHERE id=$1", [ig!.account_id]);
    clock.advance(DAY);
    await runPublishing(rt, id, wake);
    expect(fake.calls.slice(-2)).toEqual(["send", "lookup"]);
    expect(fake.posts).toHaveLength(1);
    expect((await listPublications(db, id)).find((p) => p.platform === "instagram")?.status).toBe(
      "confirmed",
    );
  },
);

it.each(["refused", "unknown"] as const)(
  "releases a %s hold only after the required evidence",
  async (kind) => {
    const fake = rt.publisher.fake!.instagram;
    vi.spyOn(fake, "publish").mockRejectedValueOnce(new Fault(kind));
    await runPublishing(rt, id, wake);
    const release = () => releasePublication(db, id, "instagram", "dry_run", clock.now());
    if (kind === "unknown") {
      await expect(release()).rejects.toThrow();
      clock.advance(15 * MINUTE);
      await rt.publisher.tick();
      expect((await listPublications(db, id))[1]?.status_reason).toBe("absent");
      clock.advance(DAY);
      const calls = fake.calls.length;
      await rt.publisher.tick();
      expect(fake.calls).toHaveLength(calls);
    }
    await release();
    await runPublishing(rt, id, wake);
    expect(fake.calls.slice(-4)).toEqual(["lookup", "create", "poll", "send"]);
    expect(fake.posts).toHaveLength(1);
  },
);

it("stops failed lookups and makes a manual recheck read-only", async () => {
  const fake = rt.publisher.fake!.instagram;
  fake.script.push("timeout_absent");
  const lookup = vi.spyOn(fake, "find").mockRejectedValue(new Fault("unknown"));
  await runPublishing(rt, id, wake);
  clock.advance(15 * MINUTE);
  await rt.publisher.tick();
  expect((await listPublications(db, id))[1]?.status_reason).toBe("lookup_failed");
  expect((await listOpenAlerts(db)).some((a) => a.kind === "publication_lookup_failed")).toBe(true);
  clock.advance(DAY);
  await rt.publisher.tick();
  expect(lookup).toHaveBeenCalledTimes(2);
  lookup.mockRestore();
  await releasePublication(db, id, "instagram", "dry_run", clock.now());
  clock.advance(15 * MINUTE);
  await rt.publisher.tick();
  expect((await listPublications(db, id))[1]?.status_reason).toBe("absent");
  expect(fake.posts).toHaveLength(0);
});

it("registers activities and dispatches past a blocked live hold with a broken vault", async () => {
  vi.stubEnv("PUBLISH_MODE", "live");
  try {
    const held = await createVideoAt(db, "scheduled");
    const account = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "live");
    await db.query(
      `INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,mode,status,status_reason)
       VALUES ($1,$2,'youtube',$3,$4,'live','held','auth')`,
      [held, account.id, held + ":youtube", clock.now()],
    );
    const worker = await createRuntime(
      { PUBLISH_MODE: "live", VAULT_KEY: "broken" },
      { db, clock, store: rt.store },
    );
    expect(() => worker.publisher).toThrow(/VAULT_KEY/);
    temporalActivities(worker);
    const start = vi.fn().mockResolvedValue({});
    await dispatchPublishing({ workflow: { start } } as unknown as Client, worker);
    expect(start).toHaveBeenCalledExactlyOnceWith(
      "publishingWorkflow",
      expect.objectContaining({ args: [id] }),
    );
  } finally {
    vi.unstubAllEnvs();
  }
});

it("uses the same injected project for dispatch, worker and operator release", async () => {
  const worker = await createRuntime(
    { GOOGLE_PROJECT_ID: "studio-test" },
    { db, clock, store: rt.store },
  );
  worker.publisher.fake!.youtube.script.push("auth");
  await runPublishing(worker, id, wake);
  const [youtube] = await listPublications(db, id);
  expect(youtube!.project).toBe("studio-test");
  await db.query("UPDATE accounts SET status='active' WHERE id=$1", [youtube!.account_id]);
  const start = vi.fn().mockResolvedValue({});
  await dispatchPublishing({ workflow: { start } } as unknown as Client, worker);
  expect(start).toHaveBeenCalledOnce();
  await releasePublication(db, id, "youtube", "dry_run", clock.now(), worker.publishing.project);
  expect((await listPublications(db, id))[0]?.status).toBe("scheduled");
});

it("reads an old grant via runtime settings and seals the refreshed token with the active key", async () => {
  const old = randomBytes(32).toString("base64");
  const active = randomBytes(32).toString("base64");
  const env = {
    PUBLISH_MODE: "live",
    GOOGLE_OAUTH_CLIENT_ID: "demo",
    GOOGLE_OAUTH_CLIENT_SECRET: "test",
    GOOGLE_OAUTH_REDIRECT_URI: "https://example.org/return",
  };
  const worker = (key: string, previous = "") =>
    createRuntime(
      { ...env, VAULT_KEY: key, VAULT_PREVIOUS_KEYS: previous },
      { db, clock, store: rt.store },
    );
  const account = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "live");
  const channels = {
    items: [{ id: "channel", contentDetails: { relatedPlaylists: { uploads: "playlist" } } }],
  };
  const http = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        access_token: "old-access",
        refresh_token: "refresh",
        scope:
          "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl",
        expires_in: 3600,
      }),
    )
    .mockResolvedValueOnce(Response.json(channels))
    .mockResolvedValueOnce(Response.json({ access_token: "new-access", expires_in: 3600 }))
    .mockResolvedValueOnce(Response.json(channels));
  vi.stubGlobal("fetch", http);
  vi.stubEnv("PUBLISH_MODE", "live");
  try {
    const first = await worker(old);
    await first.publisher.connect!(account.id, "code", "state", "state");
    clock.advance(DAY);
    const rotated = await worker(active, randomBytes(32).toString("base64") + ", " + old);
    expect((await rotated.publisher.checkHealth(account.id)).reason).toBeNull();
    expect(http).toHaveBeenCalledTimes(4);
    const activeOnly = await worker(active);
    await activeOnly.publisher.rotate!(account.id);
    await expect(first.publisher.rotate!(account.id)).rejects.toThrow("auth");
    const rows = JSON.stringify((await db.query("SELECT * FROM accounts")).rows);
    for (const secret of [active, old, "old-access", "new-access"])
      expect(rows.includes(secret)).toBe(false);
    const bad = await worker(active, old + ",invalid");
    expect(() => bad.publisher).toThrow(/^VAULT_KEY must be 32 bytes encoded as base64$/);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
