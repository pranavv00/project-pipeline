// https://vitest.dev/api/vi.html#vi-mock
import type * as Runtime from "../src/runtime";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  applyVideoEvent,
  updateVideoEditorial,
  DEMO_BRAND_ID as brandId,
  ensureAccount,
  getBrand,
  getVideoPosition,
  NEWS_STYLE_ID,
  publisherHeartbeat,
  publishingPaused,
  readBoard,
  readChannels,
  readNoteUses,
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
import { autonomy, decide, pause, switchPublishing, connectAccount } from "../src/actions";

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
  const result = await decide(input);
  expect(result.ok).toBe(false);
  expect(result.message).toContain("no review");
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
  expect((await decide({ ...input, packageId: changed.package_id, target: "reject" })).ok).toBe(
    true,
  );
  expect((await getVideoPosition(db, card.id)).state).toBe("failed");
});
it("applies an allowed approval once even with two tabs", async () => {
  const { input } = await hold(true);
  expect(await decide(input)).toEqual({ ok: true });
  expect((await decide({ ...input, target: "reject" })).ok).toBe(false);
  expect((await getVideoPosition(db, input.id)).state).toBe("reviewed");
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
  data.set("mode", "dry_run");
  data.set("brand", brandId);
  await connectAccount(data);
  expect((await readSignals(db, "dry_run")).alerts).toHaveLength(0);
});
