// Third verification pass: gate, secrets, review-to-publish integrity, and brain isolation.
// https://vitest.dev/api/
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createOfflineRunner, notesForRole } from "@studio/agents";
import { DAY, HOUR, ManualClock, ReviewAnswer, Script, type VideoId } from "@studio/core";
import {
  DEMO_BRAND_ID,
  acceptLesson,
  applyVideoEvent,
  createVideo,
  ensureAccount,
  getBrand,
  getVideo,
  readBoard,
  getLatestArtifact,
  listPublications,
  listReviews,
  saveArtifact,
  saveReview,
  setPublishingPaused,
  type Db,
} from "@studio/db";
import { createTestDb, createVideoAt, PASSING_SCORES } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import recording from "../../agents/fixtures/agents/reviewer/How_Kestrel_changed_its_hosted_pricing-a98a6c8978.json";
import { approveCommand } from "../../../apps/cli/src/commands/approve";
import { decide } from "../../../apps/dashboard/src/actions";
import { approved } from "../../publisher/src/contracts";
import { arrival, fixture } from "../../publisher/src/simulation";
import {
  createRuntime,
  decideVideo,
  operatorActions,
  runPublishing,
  runReview,
  weeklyReport,
  type Runtime,
} from "../src/index";
import { syncLearningNotes } from "../src/learning/brain";
import { demoOptions, demoRender } from "../src/review/demo";

vi.mock("../../../apps/dashboard/src/runtime", () => ({ runtime: () => ({ db, clock }) }));

let db: Db;
let dir: string;
let size: number;
let rt: Runtime;
const clock = new ManualClock("2026-12-01T00:00:00Z");
const wake = (at: number) => {
  clock.set(new Date(at));
  return Promise.resolve(true);
};

beforeAll(async () => {
  db = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "gate-secrets-v3-"));
  size = await fixture(dir);
});
beforeEach(async () => {
  clock.set("2026-12-01T00:00:00Z");
  await db.exec(
    "TRUNCATE videos, accounts, quota_ledger, alerts, lessons, review_assessments, agent_runs, publishing_waits, media_owners CASCADE; UPDATE brands SET autonomy_mode='automatic'",
  );
  await setPublishingPaused(db, false, clock.now());
  rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
});
afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

const reviewOpts = {
  ...demoOptions,
  inspect: () => Promise.resolve({ frames: ["sample.png"], quality: [] }),
};

async function rendered(topic = "Kestrel") {
  const opts = { actor: "test", at: clock.now() };
  const { videoId } = await createVideo(rt.db, { brandId: DEMO_BRAND_ID, topic }, opts);
  await applyVideoEvent(rt.db, videoId, { type: "topic_approved" }, opts);
  await demoRender(rt, videoId, 50);
  return videoId;
}

// Verifies claim.sourceUrl secrets are redacted before storing review_assessments.
it("redacts token-shaped values in claim source URLs before storing review_assessments", async () => {
  const token = "ya29.syntheticClaimUrlSecret123456789";
  const sourceUrl = `https://kestrel.example/release?access_token=${token}`;
  const videoId = await rendered();
  const script = Script.parse({
    language: "en",
    styleSlug: "news-in-24-hours",
    workingTitle: "Kestrel pricing",
    sources: [{ url: sourceUrl, title: "Hosted pricing", publisher: "Kestrel Labs" }],
    lines: [
      { id: "L1", beat: "hook", text: "Kestrel pricing" },
      {
        id: "L2",
        beat: "rate",
        text: "Kestrel cut rates by 90%",
        claims: [
          {
            text: "Kestrel cut rates by 90%",
            sourceUrl,
            figure: { label: "Price cut", value: 90, unit: "%" },
          },
        ],
      },
      { id: "L3", beat: "end", text: "Check your usage" },
    ],
  });
  await saveArtifact(db, { videoId, kind: "script", content: script, createdBy: "test" });
  // Render artifact still exists, so runReview builds a fresh package matching the new script signature.
  rt.agents = createOfflineRunner({
    db,
    clock,
    script: { reviewer: [{ output: ReviewAnswer.parse(recording) }] },
  });
  await runReview(rt, videoId, {
    ...reviewOpts,
    readSource: () => Promise.resolve("Kestrel cut rates by 50%."),
  });
  const stored = await db.query<{ assessment: unknown }>(
    "SELECT assessment FROM review_assessments",
  );
  expect(stored.rows.length).toBeGreaterThan(0);
  // Confirm checkEvidence actually populated facts reason (not an early stage_failed hold).
  expect(JSON.stringify(stored.rows)).toContain("does not support");
  expect(JSON.stringify(stored.rows)).not.toContain(token);
});

it("actually runs the reviewer and redacts token-shaped prose across all review tables", async () => {
  const videoId = await rendered();
  const token = "ya29.syntheticReviewerSecret987654321";
  rt.agents = createOfflineRunner({
    db,
    clock,
    script: { reviewer: [{ output: { ...recording, summary: "Check " + token } }] },
  });
  await runReview(rt, videoId, reviewOpts);
  expect(await listReviews(db, videoId)).toHaveLength(1);
  expect((await db.query("SELECT 1 FROM review_assessments")).rows).toHaveLength(1);
  const hits = await db.query(
    `SELECT 'reviews' AS source FROM reviews WHERE summary LIKE $1
     UNION SELECT 'review_assessments' FROM review_assessments WHERE assessment::text LIKE $1
     UNION SELECT 'video_events' FROM video_events e WHERE row_to_json(e)::text LIKE $1
     UNION SELECT 'videos' FROM videos WHERE state_detail LIKE $1
     UNION SELECT 'agent_runs' FROM agent_runs WHERE output::text LIKE $1`,
    ["%" + token + "%"],
  );
  expect(hits.rows).toEqual([]);
});

it("refuses operator approval over a needs_human review even when hold_reason is not reviewer_unsure", async () => {
  const videoId = await rendered();
  const opts = { actor: "test", at: clock.now() };
  const pkg = await saveArtifact(db, {
    videoId,
    kind: "package",
    content: {
      title: "Unsure package",
      description: "Desc",
      tags: ["tech"],
      caption: "Cap",
      thumbnailKey: "cover.png",
      styleVersion: "news-v1",
      renders: {
        youtube: {
          aspect: "9:16",
          id: (await getLatestArtifact(db, videoId, "render", "9:16"))!.id,
        },
        instagram: {
          aspect: "9:16",
          id: (await getLatestArtifact(db, videoId, "render", "9:16"))!.id,
        },
      },
    },
    createdBy: "test",
  });
  await applyVideoEvent(db, videoId, { type: "package_built" }, opts);
  await saveReview(db, {
    videoId,
    attempt: 1,
    packageArtifactId: pkg.artifact.id,
    scores: PASSING_SCORES,
    verdict: "needs_human",
    summary: "Reviewer was unsure",
    reviewer: "claude",
    at: clock.now(),
  });
  await applyVideoEvent(db, videoId, { type: "review_recorded" }, opts);
  await applyVideoEvent(db, videoId, { type: "escalated", reason: "sensitive_topic" }, opts);
  expect((await operatorActions(db, videoId)).approve).toBeNull();
  await expect(decideVideo(db, videoId, { type: "approve" }, clock.now())).rejects.toThrow();
  await expect(
    approveCommand.run({ rt, args: [videoId], values: {}, out: vi.fn(), fail: () => 1 }),
  ).rejects.toThrow(/Release unavailable/);
  const card = (await readBoard(db, "dry_run", clock.now())).find((c) => c.id === videoId)!;
  for (const target of ["approve", "reviewed"]) {
    const decision = await decide({
      id: videoId,
      target,
      revision: card.revision,
      packageId: pkg.artifact.id,
    });
    expect(decision.ok).toBe(false);
    expect(!decision.ok && decision.message).toMatch(/Release unavailable/);
  }
  await expect(
    applyVideoEvent(db, videoId, { type: "human_released", to: "reviewed" }, opts),
  ).rejects.toThrow(/passing independent review/);
  expect(await listReviews(db, videoId)).toHaveLength(1);
});

// BUG: publisher checkFile() verifies media_digest only for the MP4 video, not for thumbnailKey.
// Replacing the thumbnail bytes in storage after review sends an unreviewed cover image.
it.fails("detects a thumbnail swapped in storage after review before uploading", async () => {
  const id = await arrival(db, clock, size);
  const pkg = (await getLatestArtifact(db, id, "package"))!;
  const thumbnailKey = (pkg.content as { thumbnailKey: string }).thumbnailKey;
  await rt.store.put(thumbnailKey, Buffer.from("ORIGINAL_REVIEWED_COVER"));
  await rt.publisher.schedule(id);
  // Attacker or careless job overwrites the thumbnail object after scheduling.
  await rt.store.put(thumbnailKey, Buffer.from("TAMPERED_UNREVIEWED_COVER"));
  const result = await runPublishing(rt, id, wake);
  expect(result.destinations.every((d) => d.status !== "confirmed")).toBe(true);
});

async function measuredLesson(mode: "live" | "dry_run", topic: string) {
  const scope = { brandId: DEMO_BRAND_ID, mode } as const;
  const ids: VideoId[] = [];
  const base = Date.parse("2026-12-01T03:00:00Z");
  const account = await ensureAccount(db, DEMO_BRAND_ID, "youtube", mode);
  for (let n = 0; n < 10; n++) {
    const id = await createVideoAt(db, "scheduled", { topic: topic + " " + n });
    ids.push(id);
    const at = new Date(base + n * DAY);
    const pub = await db.query<{ id: string }>(
      `INSERT INTO publications(video_id,account_id,platform,slot_at,published_at,status,platform_post_id,idempotency_key,style_version,mode)
       VALUES ($1,$2,'youtube',$3,$3,'confirmed',$4,$5,'news-v1',$6) RETURNING id`,
      [id, account.id, at, "sim-" + n, id + ":youtube", mode],
    );
    await db.query(
      "INSERT INTO metrics(publication_id,checkpoint,captured_at,stats) VALUES ($1,'7d',$2,$3::jsonb)",
      [pub.rows[0]!.id, new Date(+at + 168 * HOUR), JSON.stringify({ views: 100 + n * 10 })],
    );
    await applyVideoEvent(db, id, { type: "publish_confirmed" }, { actor: "test" });
    await applyVideoEvent(db, id, { type: "metrics_collected" }, { actor: "test" });
  }
  const now = new Date(base + 30 * DAY);
  expect(
    await acceptLesson(
      db,
      scope,
      { platform: "youtube", metric: "views", direction: "grew", videoIds: ids },
      now,
    ),
  ).toMatchObject({ ok: true });
  return { ids, now };
}

it("keeps dry_run lessons and topics-covered completely out of live brand notes and prompts", async () => {
  const brainDir = await mkdtemp(join(tmpdir(), "brain-iso-"));
  try {
    const { ids, now } = await measuredLesson("dry_run", "Simulated story");
    const brand = (await getBrand(db, DEMO_BRAND_ID))!;
    await syncLearningNotes(db, brand, "dry_run", brainDir, now);
    const liveLessons = await notesForRole("editor_in_chief", "demo", brainDir);
    expect(liveLessons).toEqual([]);
    const dryNote = await readFile(join(brainDir, ".studio/brain/demo/dry_run/lessons.md"), "utf8");
    expect(dryNote).toContain("median 7-day views grew");
    const pub = await listPublications(db, ids[0]);
    expect(pub[0]!.mode).toBe("dry_run");
  } finally {
    await rm(brainDir, { recursive: true, force: true });
  }
});

for (const mode of ["live", "dry_run"] as const) {
  it(`redacts token-shaped strings in video topics before writing brain notes or reports (${mode})`, async () => {
    const workspace = await mkdtemp(join(tmpdir(), "brain-secret-"));
    try {
      const root = join(workspace, "brain");
      const folder =
        mode === "live" ? join(root, "demo") : join(workspace, ".studio/brain/demo/dry_run");
      const token = "ya29.syntheticTopicSecret123456789";
      const { now } = await measuredLesson(mode, "Leak " + token);
      // Reports include lesson statements, not individual topics.
      await db.query("UPDATE lessons SET statement=$1 WHERE mode=$2", ["Lesson " + token, mode]);
      const brand = (await getBrand(db, DEMO_BRAND_ID))!;
      await syncLearningNotes(db, brand, mode, root, now);
      const report = await weeklyReport(
        { ...rt, config: { ...rt.config, publishMode: mode } },
        "demo",
        "2026-W53",
        root,
      );
      const topics = await readFile(join(folder, "topics-covered.md"), "utf8");
      const lessons = await readFile(join(folder, "lessons.md"), "utf8");
      const saved = await readFile(join(folder, "reports/2026-W53.md"), "utf8");
      expect(topics).toContain("Leak [redacted]");
      expect(lessons).toContain("Lesson [redacted]");
      expect(report).toContain("Lesson [redacted]");
      expect(saved).toBe(report + "\n");
      for (const body of [topics, lessons, saved]) expect(body).not.toContain(token);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
}

it("checks a high-scoring non-pass in approved itself", async () => {
  const id = await arrival(db, clock, size);
  expect(await approved(db, id)).toBeDefined();
  const [pass] = await listReviews(db, id);
  await saveReview(db, {
    ...pass!,
    attempt: 2,
    reviewer: "fixture",
    sendBackTo: undefined,
    verdict: "needs_human",
  });
  expect(await approved(db, id)).toBeUndefined();
});

async function expectLiveRefusal(id: VideoId) {
  const [pass] = await listReviews(db, id);
  expect(await approved(db, id, "live")).toBeUndefined();
  await expect(
    applyVideoEvent(db, id, { type: "slot_assigned" }, { actor: "scheduler", mode: "live" }),
  ).rejects.toThrow(/review/);
  const account = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "live");
  await expect(
    db.query(
      `INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,mode,package_id)
     VALUES ($1,$2,'youtube',$3,$4,'live',$5)`,
      [id, account.id, id + ":youtube", clock.now(), pass!.packageArtifactId],
    ),
  ).rejects.toThrow(/independent live review/);
}

it.each([
  ["dry_run", "fixture"],
  ["dry_run", "live"],
  ["live", "fixture"],
] as const)(
  "refuses %s / %s independently in publisher, writer and SQL",
  async (mode, reviewerKind) => {
    const id = await arrival(db, clock, size);
    const [pass] = await listReviews(db, id);
    await saveReview(db, {
      ...pass!,
      attempt: 2,
      reviewer: "model",
      sendBackTo: undefined,
      mode,
      reviewerKind,
    });
    expect(await approved(db, id, "dry_run")).toBeDefined();
    await expectLiveRefusal(id);
  },
);

it("holds a dry-run pass on switching to live and routes release back through review", async () => {
  const id = await rendered();
  await runReview(rt, id, reviewOpts);
  expect(await listReviews(db, id)).toMatchObject([
    { mode: "dry_run", reviewerKind: "fixture", verdict: "pass" },
  ]);
  vi.stubEnv("PUBLISH_MODE", "live");
  vi.stubEnv("VAULT_KEY", Buffer.alloc(32, 1).toString("base64"));
  try {
    const live = await createRuntime({ PUBLISH_MODE: "live" }, { db, clock, store: rt.store });
    expect((await runPublishing(live, id, wake)).state).toBe("needs_human");
    expect((await getVideo(db, id))?.stateDetail).toContain("passing live review");
    expect(await listPublications(db, id)).toEqual([]);
    expect((await operatorActions(db, id)).targets).not.toContain("reviewed");
    const release = await decideVideo(db, id, { type: "release", to: "packaged" }, clock.now());
    expect(release.position.state).toBe("packaged");
    expect(await runReview(live, id, reviewOpts)).toMatchObject({ hold: "reviewer_unavailable" });
  } finally {
    vi.unstubAllEnvs();
  }
});

it("does not let a live operator signature promote an offline assessment", async () => {
  const id = await arrival(db, clock, size);
  const [pass] = await listReviews(db, id);
  await saveReview(db, {
    ...pass!,
    attempt: 2,
    reviewer: "operator",
    reviewerKind: "operator",
    sendBackTo: undefined,
    mode: "live",
  });
  await expectLiveRefusal(id);
});
