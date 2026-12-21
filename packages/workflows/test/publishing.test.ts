import { Fault } from "../../publisher/src/contracts";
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
import { arrival, fixture } from "../../publisher/src/simulation";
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
