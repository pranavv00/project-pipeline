import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ManualClock, transition, VideoEvent, type VideoPosition } from "@studio/core";
import {
  createVideo,
  DEMO_BRAND_ID,
  hasReviewOfCurrentPackage,
  listBrands,
  listVideos,
  migrate,
  openDb,
  readBoard,
  seedDemo,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { createRuntime } from "../runtime";
import { runResearch } from "../local";
import { noteFolder } from "../learning/brain";
import { demoWorld } from "./world";

async function replay(db: Db) {
  const positions = new Map<string, VideoPosition>();
  const events = await db.query<{
    video_id: string;
    event: unknown;
    from_state: string | null;
    to_state: string;
  }>("SELECT video_id,event,from_state,to_state FROM video_events ORDER BY id");
  for (const { video_id: id, event, from_state: from, to_state: to } of events.rows) {
    const position = positions.get(id);
    expect(from).toEqual(position?.state ?? null);
    if (!position) {
      expect(event).toEqual({ type: "created" });
      expect(to).toBe("candidate");
      positions.set(id, { state: "candidate", reworkCount: 0, reviewOnFile: false });
      continue;
    }
    const result = transition(position, VideoEvent.parse(event));
    if (!result.ok) throw new Error(result.error);
    expect(to).toBe(result.next.state);
    positions.set(id, result.next);
  }
  const videos = await listVideos(db, {});
  expect(positions.size).toBe(videos.length);
  for (const v of videos) expect(positions.get(v.id)?.state).toBe(v.state);
  return videos;
}

it("runs a complete offline world, replays every event, and removes only its additions", async () => {
  const root = await mkdtemp(join(tmpdir(), "demo-world-"));
  const db = await createTestDb();
  try {
    const clock = new ManualClock(new Date("2026-12-21T09:00:00Z"));
    const rt = await createRuntime({}, { db, clock, store: new DiskStore(join(root, "objects")) });
    const options = { brainRoot: join(root, "brain"), render: false };
    await expect(
      demoWorld({ ...rt, config: { ...rt.config, publishMode: "live" } }, options),
    ).rejects.toThrow("dry_run");
    const seed = await listBrands(db);
    const seedStyles = (await db.query<{ n: number }>("SELECT count(*) AS n FROM styles")).rows[0]!
      .n;
    const summary = await demoWorld(rt, options);
    const brands = await listBrands(db);
    expect(new Set(brands.map((brand) => brand.autonomyMode)).size).toBe(3);
    for (const brand of brands) {
      for (const platform of ["youtube", "instagram"])
        expect(
          brand.profile.postingSlots.filter((slot) => slot.platform === platform),
        ).toHaveLength(2);
    }
    const videos = await replay(db);
    const board = await readBoard(db, "dry_run", clock.now());
    for (const brand of brands) {
      const cards = board.filter((card) => card.brand_id === brand.id);
      expect(cards.some((card) => card.posts.some((post) => post.today))).toBe(true);
      expect(cards.every((card) => card.thumbnail !== null)).toBe(true);
    }
    const count = async (sql: string) =>
      (await db.query<{ n: number }>("SELECT count(*) AS n FROM " + sql)).rows[0]!.n;
    expect(await count("brands")).toBe(6);
    for (const video of videos) {
      if (["scheduled", "published", "measured"].includes(video.state))
        expect(await hasReviewOfCurrentPackage(db, video.id, { passing: true }), video.topic).toBe(
          true,
        );
    }
    expect(
      await count(`videos v WHERE state IN ('scheduled','published','measured')
      AND cleared_package_id IS DISTINCT FROM (
        SELECT package_artifact_id FROM reviews WHERE video_id=v.id ORDER BY attempt DESC LIMIT 1
      )`),
    ).toBe(0);
    expect(
      await count(`videos v WHERE hold_reason='review_exhausted' AND EXISTS (
      SELECT 1 FROM reviews WHERE video_id=v.id AND min_score<4
    )`),
    ).toBe(6);
    expect(await count("accounts")).toBe(12);
    expect(await count("accounts WHERE status='paused' AND status_reason IS NOT NULL")).toBe(1);
    for (const table of [
      "accounts",
      "publications",
      "lessons",
      "performance_runs",
      "publishing_waits",
    ])
      expect(await count(table + " WHERE mode IS DISTINCT FROM 'dry_run'")).toBe(0);
    expect(await count("scout_polls WHERE origin IS DISTINCT FROM 'recorded'")).toBe(0);
    expect(await count("scout_polls WHERE status='ok'")).toBe(6 * 6 * 15);
    expect(
      await count("(SELECT day FROM scout_polls GROUP BY day HAVING sum(fetched)>=1000) days"),
    ).toBe(15);
    expect(await count("(SELECT DISTINCT brand_id FROM lessons) learned")).toBe(6);
    expect(await count("(SELECT DISTINCT checkpoint FROM metrics) checkpoints")).toBe(3);
    expect(
      await count(`lessons l WHERE evidence_count <> 10
        OR jsonb_array_length(l.evidence->'videoIds') <> 10
        OR 10 <> (
          SELECT count(DISTINCT v.id) FROM videos v
          JOIN publications p ON p.video_id=v.id
          JOIN metrics m ON m.publication_id=p.id
          WHERE l.evidence->'videoIds' ? v.id::text AND v.brand_id=l.brand_id
            AND v.state='measured' AND p.mode=l.mode AND p.status='confirmed'
            AND p.platform=l.evidence->>'platform' AND m.checkpoint='7d'
            AND m.captured_at - p.published_at >= interval '168 hours'
            AND m.captured_at - p.published_at < interval '169 hours'
        )`),
    ).toBe(0);
    expect(
      await count(`publications p JOIN videos v ON v.id=p.video_id
        LEFT JOIN media_owners o ON o.digest=p.media_digest
        WHERE o.brand_id IS DISTINCT FROM v.brand_id`),
    ).toBe(0);
    for (const brand of new Set(videos.map((v) => v.brandId))) {
      const slate = videos.filter((v) => v.brandId === brand);
      for (const state of [
        "candidate",
        "scripted",
        "needs_human",
        "scheduled",
        "published",
        "measured",
      ])
        expect(
          slate.some((v) => v.state === state),
          brand + " " + state,
        ).toBe(true);
      expect(slate.filter((v) => v.state === "scheduled").length).toBeGreaterThanOrEqual(2);
      expect(slate.some((v) => v.holdReason === "sensitive_topic")).toBe(true);
    }
    expect(
      await count(
        "videos v JOIN video_progress p ON p.video_id=v.id WHERE v.state='scripted' AND length(p.activity)>0",
      ),
    ).toBe(6);
    expect(
      await readFile(
        join(noteFolder(options.brainRoot, "demo", "dry_run"), "reports/2026-W52.md"),
        "utf8",
      ),
    ).toContain("DRY RUN");
    const previous = await readFile(
      join(noteFolder(options.brainRoot, "demo", "dry_run"), "reports/2026-W51.md"),
      "utf8",
    );
    expect(previous).toContain("youtube — 14 posts,");
    expect(previous).toContain("instagram — 14 posts,");
    const snapshot = async () =>
      (await db.query("SELECT key,value,updated_at FROM system_flags ORDER BY key")).rows;
    const before = await snapshot();
    expect((await demoWorld(rt, options)).slice(1)).toEqual(summary);
    expect(await snapshot()).toEqual(before);
    expect(await listVideos(db, {})).toEqual(videos);
    const original = await createVideo(
      db,
      { brandId: DEMO_BRAND_ID, topic: "Operator's own idea" },
      { actor: "operator", at: clock.now() },
    );
    await demoWorld(rt, { ...options, reset: true });
    expect(await listBrands(db)).toEqual(seed);
    await expect(
      readFile(join(noteFolder(options.brainRoot, "demo", "dry_run"), "lessons.md")),
    ).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(join(options.brainRoot, "eval", "index.md"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await count("styles")).toBe(seedStyles);
    expect(await count("media_owners")).toBe(0);
    expect((await listVideos(db, {})).map((v) => v.id)).toEqual([original.videoId]);
    expect(await count("scout_reads")).toBe(0);
    expect(await count("video_events")).toBe(1);
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
}, 600000);

it("preserves the operator's earlier research, open ideas, notes and objects", async () => {
  const root = await mkdtemp(join(tmpdir(), "operator-world-"));
  const db = await createTestDb();
  try {
    const clock = new ManualClock(new Date("2026-12-21T01:00:00Z"));
    const store = new DiskStore(join(root, "objects"));
    const rt = await createRuntime({}, { db, clock, store });
    const options = { brainRoot: join(root, "brain"), days: 1, render: false };
    await runResearch(rt, { brandSlug: "demo" });
    await createVideo(
      db,
      { brandId: DEMO_BRAND_ID, topic: "New operator idea" },
      { actor: "operator", at: clock.now() },
    );
    const directory = noteFolder(options.brainRoot, "demo", "dry_run");
    await mkdir(directory, { recursive: true });
    const note = join(directory, "topics-covered.md");
    await writeFile(note, "An earlier broadcast.\n");
    await store.put("outside.mp4", Buffer.from("External object"));
    await db.query("INSERT INTO media_owners(digest,brand_id) VALUES($1,$2)", [
      "a".repeat(64),
      DEMO_BRAND_ID,
    ]);
    const snapshot = async () => ({
      brands: await listBrands(db),
      owners: (await db.query("SELECT * FROM media_owners ORDER BY digest")).rows,
      videos: await listVideos(db, {}),
      polls: (await db.query("SELECT * FROM scout_polls ORDER BY id")).rows,
      runs: (await db.query("SELECT * FROM research_runs ORDER BY day")).rows,
      accounts: (await db.query("SELECT id,status FROM accounts ORDER BY id")).rows,
      candidates: (await db.query("SELECT id,verdict FROM candidates ORDER BY id")).rows,
      events: (await db.query("SELECT * FROM video_events ORDER BY id")).rows,
      locks: (await db.query("SELECT topic_key,video_id FROM topic_locks ORDER BY topic_key")).rows,
    });
    const before = await snapshot();
    expect(before.videos.length).toBeGreaterThan(1);
    await demoWorld(rt, options);
    await demoWorld(rt, { ...options, reset: true });
    expect(await snapshot()).toEqual(before);
    expect(await readFile(note, "utf8")).toBe("An earlier broadcast.\n");
    expect((await store.get("outside.mp4")).toString()).toBe("External object");
    expect(await store.head("simulated/demo/tall.mp4")).toBeFalsy();
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
}, 180000);

it("resets through the connection the app uses, which cannot lift the audit triggers", async () => {
  const root = await mkdtemp(join(tmpdir(), "app-role-world-"));
  const db = await openDb({ embeddedDir: join(root, "pg") });
  try {
    await migrate(db);
    await seedDemo(db);
    await expect(db.exec("ALTER TABLE reviews DISABLE TRIGGER ALL")).rejects.toThrow(/owner/);
    const rt = await createRuntime(
      {},
      { db, clock: new ManualClock("2026-12-21T09:00:00Z"), store: new DiskStore(root) },
    );
    const options = { brainRoot: join(root, "brain"), days: 1, render: false };
    const seed = await listBrands(db);
    await demoWorld(rt, options);
    expect((await listBrands(db)).length).toBeGreaterThan(seed.length);
    expect(await demoWorld(rt, { ...options, reset: true })).toEqual([
      "Removed the simulated dry_run world.",
    ]);
    expect(await listBrands(db)).toEqual(seed);
    expect(await listVideos(db, {})).toEqual([]);
    expect(await demoWorld(rt, { ...options, reset: true })).toEqual([
      "No simulated world to reset.",
    ]);
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
}, 180000);
