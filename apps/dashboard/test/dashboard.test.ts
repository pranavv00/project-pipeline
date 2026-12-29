// https://vitest.dev/api/vi.html#vi-mock
import { DAY, type VideoId } from "@studio/core";
import type * as Runtime from "../src/runtime";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  applyVideoEvent,
  updateVideoEditorial,
  DEMO_BRAND_ID as brandId,
  ensureAccount,
  getBrand,
  getVideo,
  getVideoPosition,
  listReviews,
  NEWS_STYLE_ID,
  publisherHeartbeat,
  publishingPaused,
  readBoard,
  readChannels,
  readLearning,
  readNoteUses,
  readPaletteVideos,
  readVideoDetail,
  readPerformance,
  readResearch,
  readSignals,
  recordAgentRun,
  recordScoutPoll,
  recordSpend,
  saveArtifact,
  setCandidateVerdict,
  upsertCandidate,
  type Db,
} from "@studio/db";
import { createTestDb, createVideoAt, recordTestReview } from "@studio/db/testing";
import { autonomy, decide, pause, switchPublishing, connectFake } from "../src/actions";
import { renderToStaticMarkup } from "react-dom/server";
import { Learning } from "../src/screens/brain/learning";
import { operatorActions } from "@studio/workflows/operator";

let db: Db;
// The UTC date is still the 20th. Day boundaries belong to the brand.
const now = new Date("2026-12-20T19:00:00Z");
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../src/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof Runtime>();
  return { ...actual, runtime: () => ({ db, mode: "dry_run", clock: { now: () => now } }) };
});
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

async function hold(review = false) {
  const id = await createVideoAt(db, "packaged");
  if (review) await recordTestReview(db, id);
  await applyVideoEvent(
    db,
    id,
    { type: "escalated", reason: review ? "awaiting_approval" : "reviewer_unavailable" },
    { actor: "test", at: now },
  );
  const card = (await readBoard(db, "dry_run", now)).find((c) => c.id === id)!;
  return {
    card,
    input: { id, revision: card.revision, packageId: card.package_id, target: "reviewed" },
  };
}
it("refuses a forged approval without a review and permits retry", async () => {
  const { card, input } = await hold();
  expect(card.targets).not.toContain("reviewed");
  expect((await operatorActions(db, input.id)).targets).not.toContain("reviewed");
  const result = await decide(input);
  expect(result.ok).toBe(false);
  expect(!result.ok && result.message).toContain("Release unavailable");
  expect((await getVideoPosition(db, input.id)).state).toBe("needs_human");
  expect(await decide({ ...input, target: "packaged" })).toEqual({ ok: true });
});
it("binds the displayed approval to its revision and current package", async () => {
  const { card, input } = await hold(true);
  expect(card.targets).toContain("reviewed");
  expect(Object.keys(card.reviews[0]!.scores)).toHaveLength(6);
  await saveArtifact(db, {
    videoId: card.id,
    kind: "package",
    createdBy: "test",
    content: { title: "replacement" },
  });
  expect((await decide(input)).ok).toBe(false);
  const changed = (await readBoard(db, "dry_run", now)).find((c) => c.id === card.id)!;
  expect(changed.targets).not.toContain("reviewed");
  expect((await decide({ ...input, packageId: changed.package_id })).ok).toBe(false);
  const reject = { ...input, packageId: changed.package_id, target: "reject" };
  expect(await decide(reject)).toMatchObject({ ok: false, message: "A reason is required" });
  expect((await decide({ ...reject, reason: "Replaced package" })).ok).toBe(true);
  expect(await getVideo(db, card.id)).toMatchObject({ stateDetail: "Replaced package" });
  expect((await getVideoPosition(db, card.id)).state).toBe("failed");
});
it("sends a held video back with the operator's note", async () => {
  const { input } = await hold(true);
  const note = "Move the last caption up";
  expect(await decide({ ...input, target: "scripted", reason: " " + note + " " })).toEqual({
    ok: true,
  });
  expect(await getVideo(db, input.id)).toMatchObject({ state: "scripted" });
  const { rows } = await db.query<{ detail: string }>(
    "SELECT detail FROM video_events WHERE video_id=$1 ORDER BY id DESC LIMIT 1",
    [input.id],
  );
  expect(rows[0]!.detail).toBe(note);
});
it("applies an allowed approval once even with two tabs", async () => {
  const { input } = await hold(true);
  expect(await decide({ ...input, target: "approve" })).toEqual({ ok: true });
  const late = await decide({ ...input, target: "reject", reason: "late tab" });
  expect(!late.ok && late.message).toContain("changed since you opened it");
  expect((await getVideoPosition(db, input.id)).state).toBe("reviewed");
});
it("records a dashboard approval as the same rows the CLI writes", async () => {
  const { input } = await hold(true);
  expect(await operatorActions(db, input.id)).toMatchObject({ approve: "reviewed" });
  expect(await decide({ ...input, target: "approve" })).toEqual({ ok: true });
  // The shared helper stores the operator's sign-off against the reviewed package.
  const reviews = await listReviews(db, input.id);
  expect(reviews.at(-1)).toMatchObject({
    reviewer: "operator",
    verdict: "pass",
    packageArtifactId: reviews[0]!.packageArtifactId,
  });
  const events = await db.query<{ kind: string; to_state: string; actor: string }>(
    "SELECT event->>'type' AS kind,to_state,actor FROM video_events WHERE video_id=$1 ORDER BY id DESC LIMIT 1",
    [input.id],
  );
  expect(events.rows[0]).toEqual({
    kind: "human_released",
    to_state: "reviewed",
    actor: "operator",
  });
});
it("distinguishes quiet, failed, unconfigured and unchecked feeds and displays verdicts", async () => {
  const brand = (await getBrand(db, brandId))!;
  const poll = {
    startedAt: now,
    finishedAt: now,
    status: "ok",
    fetched: 2,
    newItems: 0,
    refreshedItems: 2,
    errorCategory: null,
  } as const;
  for (const source of ["rss", "reddit"] as const)
    await recordScoutPoll(db, brandId, "2026-12-21", { ...poll, source });
  await recordScoutPoll(db, brandId, "2026-12-21", {
    ...poll,
    source: "reddit",
    status: "failed",
    errorCategory: "timeout",
    fetched: 0,
    refreshedItems: 0,
  });
  await recordScoutPoll(db, brandId, "2026-12-21", {
    ...poll,
    source: "instagram",
    status: "not_configured",
    fetched: 0,
    refreshedItems: 0,
  });
  const c = await upsertCandidate(
    db,
    brandId,
    { title: "Chip", source: "rss", sourceItemId: "abc", url: "https://example.org", stats: {} },
    now,
  );
  await setCandidateVerdict(db, c!.candidateId, "rejected", "Repeat", "scout", now);
  const { day, sources, ideas } = await readResearch(db, brand, now);
  expect(day).toBe("2026-12-21");
  expect(sources.find((s) => s.source === "rss")).toMatchObject({
    status: "No new items",
    read: 2,
    refreshed: 2,
  });
  expect(sources.find((s) => s.source === "reddit")).toMatchObject({
    status: "Unavailable",
    last: now,
  });
  expect(sources.find((s) => s.source === "instagram")?.status).toBe("Not configured");
  expect(sources.find((s) => s.source === "hackernews")?.status).toBe("No successful check today");
  expect(ideas[0]).toMatchObject({ title: "Chip", verdict: "rejected", reason: "Repeat" });
});
it("lists every source research polled, and tells a ruled idea from an item it only read", async () => {
  const brand = (await getBrand(db, brandId))!;
  const poll = (source: string, tier: string, status: string, fetched: number) =>
    db.query(
      `INSERT INTO scout_polls(brand_id,day,source,tier,started_at,finished_at,status,fetched,new_items,refreshed_items)
       VALUES ($1,'2026-12-21',$2,$3,$4,$4,$5,$6,$6,0)`,
      [brandId, source, tier, now, status, fetched],
    );
  await poll("x", "official", "ok", 4);
  await poll("google_news", "licensed", "ok", 2);
  await poll("linkedin", "official", "not_configured", 0);
  // Read through the official door while the second one is not set up: it still answered.
  await poll("hackernews", "official", "ok", 10);
  await poll("hackernews", "collector", "not_configured", 0);
  const item = async (sourceItemId: string, title: string) =>
    (await upsertCandidate(
      db,
      brandId,
      { title, source: "rss", sourceItemId, url: "https://example.org/" + title, stats: {} },
      now,
    ))!.candidateId;
  await setCandidateVerdict(
    db,
    await item("x:1", "Ruled"),
    "approved",
    "Yes",
    "editor_in_chief",
    now,
  );
  await setCandidateVerdict(db, await item("x:2", "Repeated"), "rejected", "Repeat", "scout", now);
  await item("https://example.org/feed", "Unruled");

  const { sources, ideas } = await readResearch(db, brand, now);
  const status = (source: string) => sources.find((s) => s.source === source);
  expect(status("x")).toMatchObject({ read: 4, status: "New items" });
  expect(status("google_news")).toMatchObject({ read: 2 });
  expect(status("linkedin")?.status).toBe("Not configured");
  expect(status("hackernews")).toMatchObject({ read: 10, status: "New items" });
  expect(new Set(sources.map((s) => s.source)).size).toBe(sources.length);

  const idea = (title: string) => ideas.find((i) => i.title === title);
  expect(idea("Ruled")).toMatchObject({ source: "x", ruled: now });
  expect(idea("Repeated")?.ruled).toBeNull();
  expect(idea("Unruled")).toMatchObject({ source: "rss", ruled: null });
});
it("matches the exact note ID recorded in the agent system prompt", async () => {
  await recordAgentRun(db, {
    role: "writer",
    brandId,
    attempt: 1,
    mode: "fixture",
    status: "ok",
    input: { system: "--- note: demo/niche ---\nTech" },
    output: { reason: "Relevance" },
    startedAt: now,
    inputTokens: 10,
    outputTokens: 8,
    costUsd: 0,
    durationMs: 20,
  });
  expect(await readNoteUses(db, "demo/niche.md")).toMatchObject([{ decision: "Relevance" }]);
  expect(await readNoteUses(db, "demo/nich.md")).toHaveLength(0);
});
it("keeps split outcomes, slots, charges and heartbeat separate from live data", async () => {
  const brand = (await getBrand(db, brandId))!;
  const video = await createVideoAt(db, "scheduled");
  const yt = await ensureAccount(db, brandId, "youtube", "dry_run");
  const ig = await ensureAccount(db, brandId, "instagram", "dry_run");
  await db.query(
    `INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,status,confirmed_at)
 VALUES ($1,$2,'youtube','yt',$4,'confirmed',$4),($1,$3,'instagram','ig','2026-12-21T15:30:00Z','held',NULL)`,
    [video, yt.id, ig.id, now],
  );
  await recordSpend(
    db,
    { scope: "youtube_project", id: "dry:default" },
    "videos.insert",
    "receipt",
    1,
    now,
  );
  await publisherHeartbeat(db, "dry_run", now);
  const card = (await readBoard(db, "dry_run", now)).find((c) => c.id === video)!;
  expect(card.posts).toMatchObject([
    { status: "confirmed", today: true },
    { status: "held", today: false },
  ]);
  expect((await readBoard(db, "live", now)).some((c) => c.id === video)).toBe(false);
  expect(await readChannels(db, brand, "dry_run", now)).toMatchObject([
    { total: 1, used: { uploads: 1 }, last: now },
    { next: { status: "held", time: "21:00" } },
  ]);
  expect((await readChannels(db, brand, "live", now))[0]).toMatchObject({
    total: 0,
    used: { uploads: 0 },
    otherMode: true,
  });
  expect((await readSignals(db, "live")).heartbeat).toBeUndefined();
  expect((await readSignals(db, "dry_run")).heartbeat).toEqual(now);
});
it("credits measured live views to the recorded version only", async () => {
  const videoId = await createVideoAt(db, "scheduled");
  await updateVideoEditorial(db, videoId, { styleId: NEWS_STYLE_ID });
  const account = await ensureAccount(db, brandId, "youtube", "dry_run");
  await db.query(
    `INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,status,confirmed_at,mode,style_version)
 VALUES ($1,$2,'youtube','live',$3,'confirmed',$3,'live','v3')`,
    [videoId, account.id, new Date("2026-12-19T13:00:00Z")],
  );
  await db.query(
    `INSERT INTO metrics(publication_id,checkpoint,captured_at,stats) SELECT id,'24h',$1,'{"views":200}' FROM publications WHERE status='confirmed'`,
    [now],
  );
  expect(await readPerformance(db, now)).toMatchObject([
    { style_version: "v3", views: 200, videos: 1 },
  ]);
});
it("persists autonomy and kill switch settings", async () => {
  const data = new FormData();
  data.set("brand", brandId);
  data.set("mode", "approve_flagged");
  await autonomy(data);
  expect((await getBrand(db, brandId))?.autonomyMode).toBe("approve_flagged");
  await switchPublishing(data);
  expect(await publishingPaused(db)).toBe(true);
  data.set("intent", "resume");
  await switchPublishing(data);
  expect(await publishingPaused(db)).toBe(false);
});
it("pauses one fake channel and resolves its incident on reconnect", async () => {
  const a = await ensureAccount(db, brandId, "instagram", "dry_run");
  const data = new FormData();
  data.set("id", a.id);
  await pause(data);
  expect((await readSignals(db, "dry_run")).alerts).toMatchObject([{ platform: "instagram" }]);
  data.set("platform", "instagram");
  data.set("brand", brandId);
  await connectFake(data);
  expect((await readSignals(db, "dry_run")).alerts).toHaveLength(0);
});
it("never shows dry-run results as live performance", async () => {
  const brand = (await getBrand(db, brandId))!;
  const account = await ensureAccount(db, brandId, "youtube", "dry_run");
  for (const mode of ["dry_run", "live"] as const) {
    const videoIds: VideoId[] = [];
    const views = mode === "live" ? 111 : 99999;
    for (let i = 0; i < 10; i++) {
      const published = new Date(+now - (8 + i) * DAY - (mode === "live" ? 3600_000 : 0));
      const measured = new Date(+published + 7 * DAY);
      const id = await createVideoAt(db, "scheduled", { topic: "Measured " + mode });
      videoIds.push(id);
      await updateVideoEditorial(db, id, { styleId: NEWS_STYLE_ID });
      await db.query(
        `WITH post AS (
           INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,status,confirmed_at,published_at,platform_post_id,mode,style_version)
           VALUES ($1,$2,'youtube',$3,$4,'confirmed',$4,$4,$3,$5,'v1') RETURNING id
         )
         INSERT INTO metrics(publication_id,checkpoint,captured_at,stats)
         SELECT id,'24h',$6::timestamptz,$8::jsonb FROM post
         UNION ALL SELECT id,'7d',$7::timestamptz,$8::jsonb FROM post`,
        [
          id,
          account.id,
          "learn-" + id,
          published,
          mode,
          new Date(+published + DAY),
          measured,
          JSON.stringify({ views }),
        ],
      );
      await applyVideoEvent(
        db,
        id,
        { type: "publish_confirmed" },
        { actor: "test", at: published },
      );
      await applyVideoEvent(db, id, { type: "metrics_collected" }, { actor: "test", at: measured });
    }
    await db.query(
      `INSERT INTO lessons(brand_id,mode,evidence_key,statement,evidence,evidence_count,status,created_at)
       VALUES ($1,$2,$2,$3,$4::jsonb,$5,$6,$7)`,
      [
        brandId,
        mode,
        "Lesson from " + mode,
        JSON.stringify({ platform: "youtube", videoIds }),
        videoIds.length,
        mode === "live" ? "active" : "retired",
        now,
      ],
    );
  }
  const live = await readLearning(db, brandId, "live", now);
  expect(live.posts.map((p) => p.topic)).toEqual(Array(10).fill("Measured live"));
  expect(live.posts[0]!.readings["24h"]?.stats.views).toBe(111);
  expect(live.lessons.map((l) => l.statement)).toEqual(["Lesson from live"]);
  const dry = await readLearning(db, brandId, "dry_run", now);
  expect(dry.posts.map((p) => p.topic)).toEqual(Array(10).fill("Measured dry_run"));
  expect(dry.lessons.map((l) => l.statement)).toEqual(["Lesson from dry_run"]);
  expect(JSON.stringify(await readPerformance(db, now))).not.toContain("99999");

  // Search still finds a video after its numbers are in, and a live YouTube post has an address.
  expect((await readPaletteVideos(db)).filter((v) => v.state === "measured")).toHaveLength(20);
  const address = async (mode: "live" | "dry_run", postOf: "live" | "dry_run") => {
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM videos WHERE topic=$1 LIMIT 1",
      ["Measured " + postOf],
    );
    return (await readVideoDetail(db, rows[0]!.id, mode))?.publications[0]?.platform_url;
  };
  expect(await address("live", "live")).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=learn-/);
  expect(await address("dry_run", "dry_run")).toBeNull();

  const html = (mode: "live" | "dry_run") =>
    Learning({ brands: [brand], db, mode, now }).then((tree) => renderToStaticMarkup(tree));
  const liveHtml = await html("live");
  expect(liveHtml).toContain("Measured live");
  expect(liveHtml).not.toContain("Measured dry_run");
  expect(liveHtml).not.toContain("99999");
  expect(liveHtml).not.toMatch(/simulated|dry run/i);
  const dryHtml = await html("dry_run");
  // Dry-run figures are labelled as simulated before any of them is shown.
  const label = dryHtml.indexOf("Dry run: every figure here comes from simulated platforms");
  expect(label).toBeGreaterThanOrEqual(0);
  expect(label).toBeLessThan(dryHtml.indexOf("Measured dry_run"));
  expect(dryHtml).not.toContain("Measured live");
  expect(dryHtml).toContain("10 videos of evidence");
  // Posting-time advice always carries its sample size.
  expect(dryHtml).toContain("videos: 0");
});
