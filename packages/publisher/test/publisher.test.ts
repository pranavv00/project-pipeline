import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { beforeAll, beforeEach, afterAll, expect, it, vi } from "vitest";
import { DAY, ManualClock, MINUTE } from "@studio/core";
import {
  applyVideoEvent,
  getAccount,
  getVideo,
  listOpenAlerts,
  listPublications,
  publication,
  recordSpend,
  saveArtifact,
  setPublishingPaused,
  updateVideoEditorial,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { createPublisher, simulate } from "../src";
import { arrival, fixture } from "../src/simulation";

let db: Db, dir: string, size: number;
const start = "2026-12-05T00:00:00Z";
const clock = new ManualClock(start);
const http = vi.fn<typeof fetch>(() => {
  throw new Error("Unexpected HTTP");
});
let service: ReturnType<typeof createPublisher>;
beforeAll(async () => {
  db = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "m4-tests-"));
  size = await fixture(dir);
});
beforeEach(async () => {
  await db.exec("TRUNCATE videos, accounts, quota_ledger CASCADE");
  clock.set(start);
  await setPublishingPaused(db, false, clock.now());
  service = createPublisher({ db, clock, store: new DiskStore(dir), http, dryRun: true });
});
afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

async function due(bytes = size) {
  const id = await arrival(db, clock, bytes);
  const [yt, ig] = await service.schedule(id);
  clock.set(yt!.slot_at);
  return { id, yt: yt!, ig: ig!, key: yt!.idempotency_key, fake: service.fake! };
}

it("refuses a second publish with the same idempotency key in a race and a day later", async () => {
  const { key, fake } = await due();
  expect((await Promise.all([service.publish(key), service.publish(key)])).sort()).toEqual([
    "refused",
    "sent",
  ]);
  clock.advance(DAY);
  expect(await service.publish(key)).toBe("refused");
  expect(fake.youtube.posts).toHaveLength(1);
});
it("looks on the channel before any retry and adopts a timeout that succeeded", async () => {
  const { key, fake } = await due();
  fake.youtube.script.push("timeout_made");
  expect(await service.publish(key)).toBe("adopted");
  await service.tick();
  expect(fake.youtube.calls.slice(0, 2)).toEqual(["send", "lookup"]);
  expect(fake.youtube.posts).toHaveLength(1);
  expect((await publication(db, key))?.platform_post_id).toBe(fake.youtube.posts[0]?.id);
});
it("moves a quota or rate-limit error to the next slot with no further upload", async () => {
  const { key, fake, yt } = await due();
  fake.youtube.script.push("quota");
  expect(await service.publish(key)).toBe("moved");
  await service.tick();
  expect(fake.youtube.calls).toEqual(["send"]);
  expect((await publication(db, key))?.slot_at).toEqual(new Date(+yt.slot_at + DAY));
});
it("pauses one account after auth failure, alerts once, holds it, and publishes the other", async () => {
  const { id, key, fake, ig, yt } = await due();
  fake.youtube.script.push("auth");
  await service.tick();
  await service.tick();
  clock.set(ig.slot_at);
  await service.tick();
  clock.advance(15 * MINUTE);
  await service.tick();
  expect((await getAccount(db, yt.account_id)).status).toBe("paused");
  expect(await listOpenAlerts(db)).toHaveLength(1);
  expect((await publication(db, key))?.status).toBe("held");
  expect((await publication(db, ig.idempotency_key))?.status).toBe("confirmed");
  expect((await getVideo(db, id))?.state).toBe("published");
});
it("the kill switch stops all publishing and release sends held work once", async () => {
  const { fake, ig } = await due();
  await setPublishingPaused(db, true, clock.now());
  clock.set(ig.slot_at);
  await service.tick();
  expect([...fake.youtube.calls, ...fake.instagram.calls]).toEqual([]);
  await setPublishingPaused(db, false, clock.now());
  await service.tick();
  await service.tick();
  expect(fake.youtube.posts).toHaveLength(1);
  expect(fake.instagram.posts).toHaveLength(1);
});
it("dry_run cannot construct a live adapter, needs no key, records mode and makes no HTTP call", async () => {
  const { key } = await due();
  expect(service.connect).toBeUndefined();
  await service.tick();
  expect((await publication(db, key))?.mode).toBe("dry_run");
  expect(http).not.toHaveBeenCalled();
});
it.each([
  "preflight failure",
  "missing review",
  "replaced package",
  "replaced render",
  "stale topic",
  "paused brand",
] as const)("%s stops upload", async (reason) => {
  const { id, fake, yt, key } = await due(reason === "preflight failure" ? 1 : size);
  if (reason === "missing review") {
    // Simulate damaged storage independently of the append-only trigger.
    await db.exec("ALTER TABLE reviews DISABLE TRIGGER reviews_append_only");
    try {
      await db.query("DELETE FROM reviews WHERE video_id=$1", [id]);
    } finally {
      await db.exec("ALTER TABLE reviews ENABLE TRIGGER reviews_append_only");
    }
  }
  if (reason === "replaced package")
    await saveArtifact(db, { videoId: id, kind: "package", createdBy: "test", content: {} });
  if (reason === "replaced render")
    await saveArtifact(db, {
      videoId: id,
      kind: "render",
      variant: "9:16",
      createdBy: "test",
      content: {},
    });
  if (reason === "stale topic")
    await updateVideoEditorial(db, id, { freshnessDeadline: clock.now() });
  if (reason === "paused brand") await db.query("UPDATE brands SET paused = true");
  clock.set(new Date(+yt.slot_at - 30 * MINUTE));
  await service.tick();
  expect(fake.youtube.calls).toEqual([]);
  expect((await publication(db, key))?.status).toBe("held");
  if (reason === "stale topic") expect((await getVideo(db, id))?.holdReason).toBe("stale_topic");
  await db.query("UPDATE brands SET paused = false");
});
it.each([
  ["expired", { valid: false }],
  ["permissions", { permissions: false }],
] as const)("health pauses on %s and records a single alert", async (reason, report) => {
  const { yt, fake } = await due();
  Object.assign(fake.youtube.report, report);
  await service.checkHealth(yt.account_id);
  await service.checkHealth(yt.account_id);
  expect(await getAccount(db, yt.account_id)).toMatchObject({
    status: "paused",
    status_reason: reason,
    last_health_check_at: clock.now(),
    health: { reason },
  });
  expect(await listOpenAlerts(db)).toHaveLength(1);
});
it("schedules across local midnight and the week boundary, honors quota, no collisions, priority jumps the queue", async () => {
  clock.set("2026-12-05T18:29:00Z");
  await recordSpend(
    db,
    { scope: "youtube_project", id: "dry:default" },
    "videos.insert",
    "busy",
    100,
    new Date("2026-12-06T12:00:00Z"),
  );
  const first = await arrival(db, clock, size);
  const next = await service.schedule(first);
  expect(next.find((p) => p.platform === "youtube")?.slot_at.toISOString()).toBe(
    "2026-12-07T13:00:00.000Z",
  );
  expect(next.find((p) => p.platform === "instagram")?.weekday).toBe(0);
  const urgent = await arrival(db, clock, size, 2, 1);
  const priority = await service.schedule(urgent);
  expect(priority.map((p) => p.slot_at)).toEqual(next.map((p) => p.slot_at));
  for (const p of await listPublications(db, first)) {
    expect(+p.slot_at).toBe(+next.find((s) => s.platform === p.platform)!.slot_at + DAY);
  }
});
it("moves and pulls scheduled work with the same keys on rebooking", async () => {
  const { id, key, yt } = await due();
  await service.move(key, new Date(+yt.slot_at + 2 * DAY));
  expect((await publication(db, key))?.slot_reason).toBe("operator");
  await service.pull(id);
  expect((await getVideo(db, id))?.state).toBe("reviewed");
  expect((await service.schedule(id)).map((p) => p.idempotency_key)).toContain(key);
});
it("polls only one Reels container over several ticks and alerts at fifteen minutes for private posts", async () => {
  const { fake, ig } = await due();
  fake.youtube.script.push("private");
  await service.tick();
  clock.advance(14 * MINUTE);
  await service.tick();
  expect(await listOpenAlerts(db)).toHaveLength(0);
  clock.advance(MINUTE);
  await service.tick();
  expect((await listOpenAlerts(db))[0]?.kind).toBe("publication_unconfirmed");
  fake.instagram.polls = 2;
  clock.set(ig.slot_at);
  for (let i = 0; i < 3; i++) {
    await service.tick();
    clock.advance(MINUTE);
  }
  expect(fake.instagram.calls).toEqual(["create", "poll", "poll", "poll", "send"]);
});
it("runs 14 days clean with no missed or double posts", async () => {
  const expected = { expected: 14, made: 14, confirmed: 14, missed: 0, double: 0, held: {} };
  expect(await simulate()).toEqual({ youtube: expected, instagram: expected, events: [] });
}, 60000);
it("accounts for every fault in 14 days with duplicate ticks", async () => {
  const report = await simulate(true);
  expect(report.youtube).toEqual({
    expected: 14,
    made: 14,
    confirmed: 14,
    missed: 0,
    double: 0,
    held: {},
  });
  expect(report.instagram).toEqual({
    expected: 14,
    made: 14,
    confirmed: 14,
    missed: 0,
    double: 0,
    held: {},
  });
  expect(report.events).toEqual(expect.arrayContaining(["adopted", "moved", "held"]));
}, 60000);

it("a new render invalidates approval before scheduling as well as before dispatch", async () => {
  const id = await arrival(db, clock, size);
  await saveArtifact(db, {
    videoId: id,
    kind: "render",
    variant: "9:16",
    createdBy: "test",
    content: {},
  });
  await expect(service.schedule(id)).rejects.toThrow(/review/);
  expect(await listPublications(db, id)).toEqual([]);
  expect((await getVideo(db, id))?.state).toBe("reviewed");
});

it("an abandoned claim is reconciled without giving another worker permission to upload", async () => {
  const { key, fake, yt } = await due();
  await db.query(
    `UPDATE publications
     SET status = 'publishing', updated_at = $2
     WHERE id = $1`,
    [yt.id, clock.now()],
  );
  await expect(service.move(key)).rejects.toThrow();
  clock.advance(31 * MINUTE);
  await service.tick();
  expect(fake.youtube.calls).toEqual(["lookup"]);
  expect((await publication(db, key))?.status_reason).toBe("unknown");
  await expect(service.move(key)).rejects.toThrow();
});

it("stores actual late public time separately from the original slot", async () => {
  const { yt, key } = await due();
  clock.advance(8 * MINUTE);
  const sent = clock.now();
  await service.publish(key);
  clock.advance(15 * MINUTE);
  await service.tick();
  expect(await publication(db, key)).toMatchObject({
    slot_at: yt.slot_at,
    published_at: sent,
    confirmed_at: clock.now(),
  });
});

it("fences a slow Instagram poll before another worker resumes its saved container", async () => {
  const { ig, fake } = await due();
  clock.set(ig.slot_at);
  let notify!: () => void;
  let resume!: (value: boolean) => void;
  const waiting = new Promise<void>((resolve) => {
    notify = resolve;
  });
  const ready = new Promise<boolean>((resolve) => {
    resume = resolve;
  });
  vi.spyOn(fake.instagram, "ready").mockImplementationOnce(() => {
    notify();
    return ready;
  });
  const slow = service.publish(ig.idempotency_key);
  await waiting;
  clock.advance(31 * MINUTE);
  await service.tick();
  resume(true);
  await slow;
  expect(fake.instagram.calls.filter((c) => c === "create")).toHaveLength(1);
  expect(fake.instagram.calls.filter((c) => c === "send")).toHaveLength(1);
  expect(fake.instagram.posts).toHaveLength(1);
  clock.advance(15 * MINUTE);
  await service.tick();
  expect((await publication(db, ig.idempotency_key))?.status).toBe("confirmed");
});

it("refuses changed bytes at the same object key and size after reservation", async () => {
  const { key, fake } = await due();
  const path = join(dir, "demo.mp4");
  const original = await readFile(path);
  const changed = Buffer.from(original);
  changed[changed.length - 1] = changed[changed.length - 1]! ^ 1;
  try {
    await writeFile(path, changed);
    expect(await service.publish(key)).toBe("held");
    expect((await publication(db, key))?.status_reason).toBe("preflight");
    expect(fake.youtube.calls).toEqual([]);
  } finally {
    await writeFile(path, original);
  }
});

it.each(["paused", "state", "brand", "account"] as const)(
  "keeps a prepared YouTube video private when the slot guard reports %s",
  async (reason) => {
    const { key, id, yt, fake } = await due();
    clock.set(new Date(+yt.slot_at - 30 * MINUTE));
    expect(await service.publish(key)).toBe("processing");
    expect(fake.youtube.posts[0]?.visible).toBe(false);
    if (reason === "paused") await setPublishingPaused(db, true, clock.now());
    if (reason === "state")
      await applyVideoEvent(db, id, { type: "rejected" }, { actor: "operator", at: clock.now() });
    if (reason === "brand") await db.query("UPDATE brands SET paused=true");
    if (reason === "account")
      await db.query("UPDATE accounts SET status='paused' WHERE id=$1", [yt.account_id]);
    try {
      clock.set(yt.slot_at);
      expect(await service.publish(key)).toBe("held");
      expect(await publication(db, key)).toMatchObject({ status: "held", status_reason: reason });
      expect(fake.youtube.posts[0]?.visible).toBe(false);
      expect(fake.youtube.calls).toEqual(["send", "thumbnail"]);
      if (reason === "paused") {
        clock.advance(35 * MINUTE);
        await setPublishingPaused(db, false, clock.now());
        await service.tick();
        expect(fake.youtube.posts).toHaveLength(1);
        expect(fake.youtube.posts[0]).toMatchObject({ visible: true, at: clock.now() });
        clock.advance(15 * MINUTE);
        await service.tick();
        expect((await publication(db, key))?.status).toBe("confirmed");
      }
    } finally {
      await db.query("UPDATE brands SET paused=false");
    }
  },
);

it("skips a replay before any insert or slot allocation", async () => {
  const { id, yt } = await due();
  await db.exec(`CREATE FUNCTION reject_replay() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RAISE EXCEPTION 'unexpected duplicate reservation'; END $$;
 CREATE TRIGGER reject_replay BEFORE INSERT ON publications FOR EACH ROW EXECUTE FUNCTION reject_replay();`);
  try {
    expect((await service.schedule(id))[0]).toEqual(yt);
  } finally {
    await db.exec("DROP TRIGGER reject_replay ON publications; DROP FUNCTION reject_replay()");
  }
});

it("protects an existing video/platform reservation whose legacy key bypasses the key check", async () => {
  const { id, yt } = await due();
  await db.query("DELETE FROM publications WHERE id=$1", [yt.id]);
  await db.query(
    `INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,status,package_id,render_id)
 VALUES($1,$2,'youtube','legacy',$3,'held',$4,$5)`,
    [id, yt.account_id, yt.slot_at, yt.package_id, yt.render_id],
  );
  await service.schedule(id);
  expect(await publication(db, "legacy")).toMatchObject({ status: "held", slot_at: yt.slot_at });
});

it("refuses the upload when the final send compare-and-set affects no row", async () => {
  const { key, fake } = await due();
  await db.exec(`CREATE FUNCTION lose_claim() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RETURN NULL; END $$;
 CREATE TRIGGER lose_claim BEFORE UPDATE ON publications FOR EACH ROW
 WHEN (OLD.preparing AND NOT NEW.preparing) EXECUTE FUNCTION lose_claim();`);
  try {
    expect(await service.publish(key)).toBe("refused");
    expect(fake.youtube.calls).toEqual([]);
  } finally {
    await db.exec("DROP TRIGGER lose_claim ON publications; DROP FUNCTION lose_claim()");
  }
});

it("keeps a valid old grant active when the daily quota is empty", async () => {
  const { yt, fake } = await due();
  fake.youtube.report.ageDays = 61;
  expect((await service.checkHealth(yt.account_id)).reason).toBe("old");
  fake.youtube.report.remaining = 0;
  expect((await service.checkHealth(yt.account_id)).reason).toBe("quota");
  expect((await getAccount(db, yt.account_id)).status).toBe("active");
});

it("alerts once after a day of consecutive timeouts and resets on success", async () => {
  const { yt, fake } = await due();
  const check = vi.spyOn(fake.youtube, "health").mockRejectedValue(new Error("timeout"));
  const since = +clock.now();
  for (let n = 0; n <= 5; n++) {
    await service.checkHealth(yt.account_id);
    expect(await getAccount(db, yt.account_id)).toMatchObject({
      status: "active",
      health: { reason: "transient", failedSince: since },
      last_health_check_at: clock.now(),
    });
    expect(await listOpenAlerts(db)).toHaveLength(n < 4 ? 0 : 1);
    clock.advance(DAY / 4);
  }
  check.mockRestore();
  await service.checkHealth(yt.account_id);
  expect((await getAccount(db, yt.account_id)).health.failedSince).toBeUndefined();
});
