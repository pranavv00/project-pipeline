import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  CutList,
  CutMs,
  DAY,
  HOUR,
  ManualClock,
  ReviewAnswer,
  Script,
  SourceClip,
  SourceMs,
  Transcript,
  VideoPackage,
  type BrandId,
} from "@studio/core";
import {
  addBrand,
  applyVideoEvent,
  createVideo,
  DEMO_BRAND_ID,
  getBrandBySlug,
  getLatestArtifact,
  getVideo,
  listPublications,
  publication,
  saveArtifact,
  setPublishingPaused,
  setVideoOrigin,
  type Db,
} from "@studio/db";
import { createTestDb, createVideoAt, PASSING_SCORES } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { tokensForStyle } from "@studio/render/tokens";
import recording from "@studio/agents/fixtures/reviewer.json";
import { createRuntime, type Runtime } from "../src/runtime";
import { checkEvidence } from "../src/review/checks";
import { createReviewActivities } from "../src/review/activities";
import { createProductionActivities } from "../src/production/activities";
import { createLearningActivities } from "../src/learning/activities";
import { finishExperiment, startExperiment } from "../src/learning/experiments";
import { weeklyReport } from "../src/learning/report";
import { decideVideo, operatorActions } from "../src/publishing/operator";
import { pipelineActivities } from "../src/pipeline/activities";
import { startFootage } from "../src/footage/local";
import { createFootageActivities } from "../src/footage/activities";
import { demoOptions, demoRender } from "../src/review/demo";
import { fixture } from "@studio/publisher/simulation";
import { marker, prepareDelivery } from "@studio/publisher/contracts";
import { DEMO_WORDS, makeClip, patternRenderer, placedTranscriber } from "../src/footage/fixture";

let db: Db;
let dir: string;
let brainDir: string;
let rt: Runtime;
const clock = new ManualClock("2026-12-21T08:00:00Z");

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "wf-verify4-"));
  brainDir = await mkdtemp(join(tmpdir(), "wf-verify4-brain-"));
  db = await createTestDb();
});

beforeEach(async () => {
  clock.set("2026-12-21T08:00:00Z");
  await db.exec(
    "TRUNCATE videos, accounts, quota_ledger, alerts, lessons, learning_experiments, performance_runs, review_assessments, agent_runs, media_owners CASCADE",
  );
  await db.query("DELETE FROM brand_styles WHERE brand_id <> $1", [DEMO_BRAND_ID]);
  await db.query("DELETE FROM brands WHERE id <> $1", [DEMO_BRAND_ID]);
  await db.query("UPDATE brands SET autonomy_mode='automatic', paused=false WHERE id=$1", [
    DEMO_BRAND_ID,
  ]);
  await setPublishingPaused(db, false, clock.now());
  rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
});

afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
  await rm(brainDir, { recursive: true, force: true });
});

const okReview = ReviewAnswer.parse({
  ...recording,
  scores: PASSING_SCORES,
  confident: true,
  thumbnail: 1,
  summary: "Looks accurate",
});

async function seedMeasuredTen(
  brandId: BrandId,
  mode: "dry_run" | "live" = "dry_run",
  startDayOffset = 0,
) {
  const ids = [];
  const start = Date.parse("2026-11-01T00:00:00Z") + startDayOffset * DAY;
  for (let i = 0; i < 10; i++) {
    const id = await createVideoAt(db, "packaged", { brandId, topic: `Measured ${i}` });
    const { artifact: pkg } = await saveArtifact(db, {
      videoId: id,
      kind: "package",
      createdBy: "packager",
      content: { title: `T${i}` },
    });
    await db.query(
      "INSERT INTO reviews(video_id, attempt, package_artifact_id, scores, min_score, verdict, summary, reviewer, mode, reviewer_kind) VALUES ($1, 1, $2, $3::jsonb, 5, 'pass', 'ok', $4, $5, $6)",
      [
        id,
        pkg.id,
        JSON.stringify(PASSING_SCORES),
        mode === "live" ? "claude-opus-5-5" : "fixture",
        mode,
        mode === "live" ? "live" : "fixture",
      ],
    );
    const evOpts = { actor: "test", at: clock.now(), mode };
    await applyVideoEvent(db, id, { type: "review_recorded" }, evOpts);
    await applyVideoEvent(db, id, { type: "review_passed" }, evOpts);
    const pubAt = new Date(start + i * DAY);
    const { rows: acct } = await db.query<{ id: string }>(
      "INSERT INTO accounts(brand_id, platform, mode, status) VALUES ($1, 'youtube', $2, 'active') ON CONFLICT (brand_id, platform) DO UPDATE SET status='active' RETURNING id",
      [brandId, mode],
    );
    const { rows: pub } = await db.query<{ id: string }>(
      `INSERT INTO publications(video_id, account_id, platform, idempotency_key, slot_at, weekday, slot_kind, style_version, mode, package_id, render_id, status, platform_post_id, published_at, confirmed_at)
       VALUES ($1, $2, 'youtube', $3, $4, 1, 'slot', 'v1', $5, $6, $6, 'confirmed', $7, $4, $4) RETURNING id`,
      [id, acct[0]!.id, id + ":youtube", pubAt, mode, pkg.id, "post-" + i],
    );
    await applyVideoEvent(db, id, { type: "slot_assigned" }, evOpts);
    await applyVideoEvent(db, id, { type: "publish_confirmed" }, evOpts);
    await applyVideoEvent(db, id, { type: "metrics_collected" }, evOpts);
    const views = i < 5 ? 100 : 500;
    await db.query(
      "INSERT INTO metrics(publication_id, checkpoint, captured_at, stats) VALUES ($1, '7d', $2, $3::jsonb)",
      [pub[0]!.id, new Date(+pubAt + 168 * HOUR), JSON.stringify({ views })],
    );
    ids.push(id);
  }
  return ids;
}

describe("verify4 workflows: footage, review checks, style looks, learning, and operator holds", () => {
  // BUG: review/activities.ts:174-182 omits `tags` from unspokenNumber(), so an invented figure
  // placed in `tags` (e.g. "top 10 ai tools") escapes the footage unspoken-number gate.
  it.fails(
    "blocks an unspoken number in footage package tags during review",
    async () => {
      const clipPath = join(dir, "tags-clip.mp4");
      await makeClip(clipPath, 13);
      const intake = await startFootage(rt, {
        brandSlug: "demo",
        file: clipPath,
        own: true,
        topic: "No numbers spoken",
        look: "editorial",
      });
      expect(intake.ok).toBe(true);
      if (!intake.ok) return;
      const videoId = intake.videoId;
      const noNumberWords = DEMO_WORDS.replace(/\d+/g, "bahut");
      const footageActs = createFootageActivities(rt, {
        transcriber: placedTranscriber(noNumberWords, join(dir, "tags-tr.json")),
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "tags-chunks"),
      });
      const prep = await footageActs.prepare({ videoId, checkSensitive: false });
      expect(prep.ok).toBe(true);
      const planned = await footageActs.plan({ videoId, revision: 0, feedback: null });
      expect(planned.ok).toBe(true);
      await footageActs.render({ videoId, revision: 0, feedback: null });
      await applyVideoEvent(
        db,
        videoId,
        { type: "render_completed" },
        { actor: "editor", at: clock.now() },
      );
      const afterRender = await getVideo(db, videoId);
      expect(afterRender?.state).toBe("rendered");

      const clipRow = (await getLatestArtifact(db, videoId, "source_clip"))!;
      const planRow = (await getLatestArtifact(db, videoId, "edit_plan"))!;
      const portrait = (await getLatestArtifact(db, videoId, "render", "9:16"))!;
      const landscape = await getLatestArtifact(db, videoId, "render", "16:9");
      const coverKey = `${videoId}/covers/0.png`;
      await writeFile(join(dir, "cover.png"), Buffer.from([137, 80, 78, 71]));
      await rt.store.put(coverKey, Buffer.from([137, 80, 78, 71]));
      const renders = {
        instagram: { aspect: "9:16" as const, id: portrait.id, version: portrait.version },
        youtube: landscape
          ? { aspect: "16:9" as const, id: landscape.id, version: landscape.version }
          : { aspect: "9:16" as const, id: portrait.id, version: portrait.version },
      };
      const delivery = prepareDelivery(videoId, {
        title: "Simple talk",
        description: "Simple summary #simple",
        caption: "Simple summary #simple",
        tags: ["top 10 ai tools"],
        styleVersion: "footage-editorial",
        thumbnailKey: coverKey,
        renders,
      });
      const pkg = VideoPackage.parse({
        titles: Array.from({ length: 10 }, (_, i) => ({
          title: i === 0 ? "Simple talk" : `Simple talk variant ${i}`,
          score: 90 - i,
        })),
        summary: "Simple summary",
        hashtags: ["#simple"],
        thumbnails: ["Simple A", "Simple B", "Simple C"],
        thumbnailKeys: [coverKey, `${videoId}/covers/1.png`, `${videoId}/covers/2.png`],
        ...delivery,
        renders,
      });
      await rt.store.put(`${videoId}/covers/1.png`, Buffer.from([137, 80, 78, 71]));
      await rt.store.put(`${videoId}/covers/2.png`, Buffer.from([137, 80, 78, 71]));
      const sig = [clipRow.id, planRow.id, portrait.id, landscape?.id].join("/");
      const { artifact: pkgArt } = await saveArtifact(db, {
        videoId,
        kind: "package",
        createdBy: "packager",
        content: pkg,
        meta: { signature: sig },
      });
      await applyVideoEvent(
        db,
        videoId,
        { type: "package_built" },
        { actor: "packager", at: clock.now() },
      );
      const latestEvt = (
        await db.query<{ id: number }>(
          "SELECT id FROM video_events WHERE video_id=$1 ORDER BY id DESC LIMIT 1",
          [videoId],
        )
      ).rows[0]!.id;

      const passRt = await createRuntime(
        {},
        {
          db,
          clock,
          store: rt.store,
          agents: {
            mode: "fixture",
            run: () =>
              Promise.resolve({
                output: okReview as never,
                usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
                durationMs: 1,
                attempts: 1,
              }),
          },
        },
      );
      const acts = createReviewActivities(passRt, {
        ...demoOptions,
        inspect: () => Promise.resolve({ frames: ["f.png"], quality: [] }),
      });
      const assessment = await acts.assessVideo({
        videoId,
        eventId: latestEvt,
        packageId: pkgArt.id,
      });
      expect("hold" in assessment && assessment.hold === "stage_failed").toBe(true);
    },
    180_000,
  );

  // BUG: checkEvidence() (packages/workflows/src/review/checks.ts:103-112) inspects only
  // title, summary, caption, and thumbnails — skipping description, tags, and hashtags.
  it.fails(
    "flags an invented figure placed in generated package description, tags, or hashtags",
    () => {
      const script = Script.parse({
        language: "en",
        workingTitle: "Kestrel pricing",
        styleSlug: "news-in-24-hours",
        lines: [
          { id: "L1", beat: "hook", text: "Kestrel pricing update." },
          {
            id: "L2",
            beat: "fact",
            text: "Rates dropped 50%.",
            claims: [
              {
                text: "Kestrel reduced rates by 50%",
                sourceUrl: "https://kestrel.example/release",
                figure: { label: "Rate cut", value: 50, unit: "%" },
              },
            ],
          },
          { id: "L3", beat: "end", text: "Check your bill." },
        ],
        sources: [
          { title: "Release", publisher: "Kestrel Labs", url: "https://kestrel.example/release" },
        ],
      });
      const checked = checkEvidence(okReview, {
        package: {
          title: "Kestrel pricing",
          summary: "Rates dropped 50%.",
          caption: "Rates dropped 50%.",
          thumbnails: ["Rates cut", "Half price", "Hosted update"],
          description: "Save 90% today.",
          tags: ["90% discount"],
          hashtags: ["#save90"],
        } as never,
        script,
        captions: ["Rates dropped 50%."],
        pages: new Map([
          ["https://kestrel.example/release", "Kestrel Labs reduced hosted rates by 50%."],
        ]),
        quality: [],
        order: ["headline_card"],
        history: [],
      });
      expect(checked.scores.facts.score).toBeLessThan(4);
    },
  );

  // BUG: packages/workflows/src/footage/activities.ts:427 keys cached cut windows only by
  // `${clip.normalised.sha256}:${settings.lengthMs}`, omitting the chosen window span.
  // When --correct shifts the chosen window, plan() loads the old CutList with new timestamps.
  it.fails(
    "rebuilds the cut window instead of reusing a stale windowKey when a correction shifts the hook",
    async () => {
      const clipPath = join(dir, "window-clip.mp4");
      await makeClip(clipPath, 13);
      const intake = await startFootage(rt, {
        brandSlug: "demo",
        file: clipPath,
        own: true,
        topic: "Window shift",
        look: "editorial",
        lengthSec: 6,
      });
      expect(intake.ok).toBe(true);
      if (!intake.ok) return;
      const videoId = intake.videoId;
      const clip = SourceClip.parse((await getLatestArtifact(db, videoId, "source_clip"))!.content);
      const fullCut = CutList.parse({
        schemaVersion: 1,
        sourceSha256: clip.normalised.sha256,
        sourceDurationMs: clip.normalised.durationMs,
        cutDurationMs: clip.normalised.durationMs,
        settings: {
          silenceThresholdDb: -35,
          minSilenceMs: 400,
          padMs: 60,
          minKeepMs: 100,
          joinFadeMs: 12,
        },
        kept: [{ sourceStartMs: 0, sourceEndMs: clip.normalised.durationMs, cutStartMs: 0 }],
        removed: [],
        verified: {
          outputSha256: clip.normalised.sha256,
          outputDurationMs: clip.normalised.durationMs,
          maxJoinErrorMs: 0,
        },
      });
      await saveArtifact(db, {
        videoId,
        kind: "cut_list",
        createdBy: "editor",
        content: fullCut,
        storageKey: clip.normalised.storageKey,
        idempotencyKey: "footage:cut:" + clip.normalised.sha256,
      });
      const mk = (i: number, text: string, start: number, end: number) => ({
        roman: text,
        heard: text,
        sourceStartMs: SourceMs.parse(start),
        sourceEndMs: SourceMs.parse(end),
        cutStartMs: CutMs.parse(start),
        cutEndMs: CutMs.parse(end),
        confidence: 0.99,
        index: i,
      });
      const baseWords = [
        mk(0, "Plain", 100, 400),
        mk(1, "intro", 450, 800),
        mk(2, "line", 850, 1200),
        mk(3, "goes", 1250, 1600),
        mk(4, "right", 1650, 2000),
        mk(5, "here.", 2050, 2500),
        mk(6, "um", 6500, 6900),
        mk(7, "this", 6950, 7300),
        mk(8, "costs", 7350, 7700),
        mk(9, "way", 7750, 8100),
        mk(10, "less", 8150, 8500),
        mk(11, "today.", 8550, 9000),
        mk(12, "Done.", 9100, 9600),
      ].map(({ index: _i, ...w }) => w);
      const tr = Transcript.parse({
        schemaVersion: 1,
        engine: { name: "fake", model: "test", modelSha256: null },
        language: "en",
        cutDurationMs: clip.normalised.durationMs,
        words: baseWords.map((w) => ({ ...w, language: "en" })),
        gaps: [],
      });
      await saveArtifact(db, { videoId, kind: "transcript", createdBy: "editor", content: tr });
      await saveArtifact(db, {
        videoId,
        kind: "framing",
        variant: "9:16",
        createdBy: "editor",
        content: {
          schemaVersion: 1,
          aspect: "9:16",
          detector: "centre",
          confidence: 1,
          sourceWidth: 1080,
          sourceHeight: 1920,
          keys: [{ sourceMs: 0, crop: { left: 0, top: 0, right: 1, bottom: 1 }, face: null }],
        },
      });
      const acts = createFootageActivities(rt, {
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "win-chunks"),
      });
      const firstPlan = await acts.plan({ videoId, revision: 0, feedback: null });
      expect(firstPlan, JSON.stringify(firstPlan)).toMatchObject({ ok: true });

      // Now correct word 6 ("um") to a strong question hook so chooseWindow picks a later span.
      const shifted = Transcript.parse({
        ...tr,
        words: baseWords.map((w, i) =>
          i === 6
            ? { ...w, roman: "Why?", heard: "Why?", language: "en" as const }
            : { ...w, language: "en" as const },
        ),
      });
      await saveArtifact(db, {
        videoId,
        kind: "transcript",
        createdBy: "operator",
        content: shifted,
        meta: { corrected: true },
      });
      const secondPlan = await acts.plan({ videoId, revision: 1, feedback: "word fix" });
      expect(secondPlan, JSON.stringify(secondPlan)).toMatchObject({ ok: true });
    },
    180_000,
  );

  // BUG: startFootage() (packages/workflows/src/footage/local.ts:79-85) keys raw and normalised
  // clips only by SHA-256 without brand.id or videoId, so two brands share the same storage objects.
  it.fails(
    "scopes raw and normalised footage storage keys per brand or video",
    async () => {
      const clipPath = join(dir, "shared.mp4");
      await makeClip(clipPath, 13);
      const demoProfile = (await getBrandBySlug(db, "demo"))!.profile;
      await addBrand(
        db,
        {
          slug: "other-brand",
          name: "Other Brand",
          language: "en",
          styles: ["news-in-24-hours"],
          profile: demoProfile,
        },
        brainDir,
      );
      const a = await startFootage(rt, {
        brandSlug: "demo",
        file: clipPath,
        own: true,
        topic: "A",
      });
      const b = await startFootage(rt, {
        brandSlug: "other-brand",
        file: clipPath,
        own: true,
        topic: "B",
      });
      expect(a.ok && b.ok).toBe(true);
      if (!a.ok || !b.ok) return;
      const clipA = SourceClip.parse(
        (await getLatestArtifact(db, a.videoId, "source_clip"))!.content,
      );
      const clipB = SourceClip.parse(
        (await getLatestArtifact(db, b.videoId, "source_clip"))!.content,
      );
      expect(clipA.original.storageKey).not.toBe(clipB.original.storageKey);
      expect(clipA.normalised.storageKey).not.toBe(clipB.normalised.storageKey);
    },
    180_000,
  );

  // BUG: operatorActions() (packages/workflows/src/publishing/operator.ts:38-45) does not check
  // `holdReason === "operator_correction"`, so an off-brand footage clip escalated by holdForEditor
  // still offers `approve: "approved"`.
  it.fails(
    "does not offer topic approval for a footage video held with operator_correction",
    async () => {
      const { videoId } = await createVideo(
        db,
        { brandId: DEMO_BRAND_ID, topic: "Off-brand clip", sensitive: false },
        { actor: "operator", at: clock.now() },
      );
      await setVideoOrigin(db, videoId, "footage");
      const eventId = (
        await db.query<{ id: number }>(
          "SELECT id FROM video_events WHERE video_id=$1 ORDER BY id DESC LIMIT 1",
          [videoId],
        )
      ).rows[0]!.id;
      await pipelineActivities(rt).holdForEditor(videoId, eventId, "off brand");
      const actions = await operatorActions(db, videoId);
      expect(actions.approve).toBeNull();
    },
  );

  // BUG: production/activities.ts:267 calls `loadTokens(brand.profile.designTokens)` instead of
  // `tokensForStyle(brand.profile.designTokens, style.spec)`, ignoring style.spec.look on all five styles.
  it.fails("applies style.spec.look tokens during production planning", async () => {
    const style = (
      await db.query<{ id: string; spec: { look?: string } }>(
        "SELECT id, spec FROM styles WHERE slug = 'one-chart-proof'",
      )
    ).rows[0];
    expect(style?.spec.look).toBe("one-chart-proof");
    await db.query(
      "INSERT INTO brand_styles(brand_id, style_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [DEMO_BRAND_ID, style!.id],
    );
    const { videoId } = await createVideo(
      db,
      {
        brandId: DEMO_BRAND_ID,
        topic: "Chart proof",
        styleId: style!.id as never,
        sensitive: false,
      },
      { actor: "operator", at: clock.now() },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "topic_approved" },
      { actor: "editor", at: clock.now() },
    );
    const script = Script.parse({
      language: "en",
      workingTitle: "Chart proof",
      styleSlug: "one-chart-proof",
      lines: [
        { id: "L1", beat: "hook", text: "Chart proof update." },
        {
          id: "L2",
          beat: "fact",
          text: "Rates dropped 50%.",
          claims: [
            {
              text: "50% drop",
              sourceUrl: "https://kestrel.example/release",
              figure: { label: "Rate cut", value: 50, unit: "%" },
            },
          ],
        },
        { id: "L3", beat: "end", text: "Watch the trend." },
      ],
      sources: [
        { title: "Release", publisher: "Kestrel Labs", url: "https://kestrel.example/release" },
      ],
    });
    await saveArtifact(db, {
      videoId,
      kind: "script",
      createdBy: "writer",
      content: script,
      idempotencyKey: "production:script",
    });
    await applyVideoEvent(
      db,
      videoId,
      { type: "script_written" },
      { actor: "writer", at: clock.now() },
    );
    const prod = createProductionActivities(rt);
    await prod.plan({ videoId, revision: 0, problems: [] });
    const plan = (await getLatestArtifact(db, videoId, "scene_plan"))!;
    expect(plan.meta.tokens).toEqual(tokensForStyle("demo", style!.spec));
  });

  // BUG: finishExperiment() (packages/workflows/src/learning/experiments.ts:64-75) requires every
  // assigned video to have an on-time 7d reading (`onCheckpoint`). A single late 7d capture can
  // never be overwritten, permanently deadlocking the brand's experiment slot.
  it.fails(
    "does not permanently deadlock finishExperiment when one assigned video's 7d metric is late",
    async () => {
      const ids = await seedMeasuredTen(DEMO_BRAND_ID, "dry_run");
      await db.transaction(async (tx) => {
        await tx.query("SELECT set_config('studio.state_writer', 'state-machine', true)");
        await tx.query("UPDATE videos SET state='published' WHERE id = ANY($1::uuid[])", [ids]);
      });
      const expId = await startExperiment(
        db,
        {
          brandId: DEMO_BRAND_ID,
          mode: "dry_run",
          platform: "youtube",
          variable: "hook_style",
          metric: "views",
          arms: [
            { label: "A", videos: ids.slice(0, 5) },
            { label: "B", videos: ids.slice(5, 10) },
          ],
        },
        clock.now(),
      );
      expect(expId).toBeTruthy();
      await db.transaction(async (tx) => {
        await tx.query("SELECT set_config('studio.state_writer', 'state-machine', true)");
        await tx.query("UPDATE videos SET state='measured' WHERE id = ANY($1::uuid[])", [ids]);
      });
      // Make the last video's 7d reading arrive 2 hours late (outside [168h, 169h)).
      await db.query(
        `UPDATE metrics SET captured_at = p.published_at + interval '170 hours'
       FROM publications p WHERE metrics.publication_id = p.id AND p.video_id = $1 AND metrics.checkpoint = '7d'`,
        [ids[9]],
      );
      const finished = await finishExperiment(
        db,
        { brandId: DEMO_BRAND_ID, mode: "dry_run" },
        clock.now(),
      );
      expect(finished).not.toBeNull();
    },
  );

  // BUG: learning/activities.ts:104-156 caches `{ accepted: 0, refused: 0, stopped: null }` from
  // fixture mode (when no recording exists) under the non-expiring `batch` key, blocking later live
  // analysis of the same cohort.
  it.fails(
    "does not permanently cache an empty fixture analyze() result so a later live run can analyze it",
    async () => {
      await seedMeasuredTen(DEMO_BRAND_ID, "dry_run");
      const stats = { mode: "dry_run" as const, stats: () => Promise.resolve({ views: 100 }) };
      const first = await createLearningActivities(rt, stats, brainDir).analyze({
        brandId: DEMO_BRAND_ID,
        mode: "dry_run",
      });
      expect(first).toEqual({ accepted: 0, refused: 0, stopped: null });

      const liveAgentRt = await createRuntime(
        {},
        {
          db,
          clock,
          store: rt.store,
          agents: {
            mode: "live",
            run: () =>
              Promise.resolve({
                output: { lessons: [] } as never,
                usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
                durationMs: 1,
                attempts: 1,
              }),
          },
        },
      );
      let called = false;
      liveAgentRt.agents = {
        mode: "live",
        run: () => {
          called = true;
          return Promise.resolve({
            output: { lessons: [] } as never,
            usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
            durationMs: 1,
            attempts: 1,
          });
        },
      };
      await createLearningActivities(liveAgentRt, stats, brainDir).analyze({
        brandId: DEMO_BRAND_ID,
        mode: "dry_run",
      });
      expect(called).toBe(true);
    },
  );

  // BUG: weeklyReport() (packages/workflows/src/learning/report.ts:141) filters `mature` only by
  // `dayOf(r.captured) <= start`, not `r.captured <= rt.clock.now()`, leaking future readings from
  // later in the same ISO week into slotAdvice.
  it.fails(
    "excludes 7d readings captured after clock.now() from weeklyReport slotAdvice",
    async () => {
      const idsA = await seedMeasuredTen(DEMO_BRAND_ID, "dry_run", 0);
      const idsB = await seedMeasuredTen(DEMO_BRAND_ID, "dry_run", 10);
      const mondayNow = new Date("2026-12-21T01:00:00Z"); // 2026-W52 Monday morning (06:30 IST)
      clock.set(mondayNow);
      const pastCapture = new Date("2026-12-20T05:00:00Z"); // Sunday 10:30 IST
      const futureCapture = new Date("2026-12-21T18:00:00Z"); // Monday 23:30 IST (after clock.now()!)
      await db.query(
        `UPDATE metrics SET captured_at = $2, stats = '{"views":100}'::jsonb
       FROM publications p WHERE metrics.publication_id = p.id AND p.video_id = ANY($1::uuid[])`,
        [idsA, pastCapture],
      );
      await db.query(`UPDATE publications SET published_at = $2 WHERE video_id = ANY($1::uuid[])`, [
        idsA,
        new Date(+pastCapture - 168 * HOUR),
      ]);
      await db.query(
        `UPDATE metrics SET captured_at = $2, stats = '{"views":999999}'::jsonb
       FROM publications p WHERE metrics.publication_id = p.id AND p.video_id = ANY($1::uuid[])`,
        [idsB, futureCapture],
      );
      await db.query(`UPDATE publications SET published_at = $2 WHERE video_id = ANY($1::uuid[])`, [
        idsB,
        new Date(+futureCapture - 168 * HOUR),
      ]);
      const md = await weeklyReport(rt, "demo", "2026-W52", brainDir);
      expect(md).not.toContain("999999");
    },
  );

  // BUG: operator.ts:111-117 cancels held publications where `platform_post_id IS NULL` without
  // checking `private_id IS NULL`, so releasing a video held with `unpublished` (private YouTube
  // upload already on the channel) to `approved` lets rescheduling wipe `private_id` and re-upload.
  it.fails(
    "preserves private_id when releasing a video with an unpublished private YouTube upload",
    async () => {
      const size = await fixture(dir);
      const { videoId } = await createVideo(
        db,
        { brandId: DEMO_BRAND_ID, topic: "Private YT upload", sensitive: false },
        { actor: "test", at: clock.now() },
      );
      await applyVideoEvent(
        db,
        videoId,
        { type: "topic_approved" },
        { actor: "test", at: clock.now() },
      );
      await applyVideoEvent(
        db,
        videoId,
        { type: "script_written" },
        { actor: "test", at: clock.now() },
      );
      await applyVideoEvent(
        db,
        videoId,
        { type: "scenes_planned" },
        { actor: "test", at: clock.now() },
      );
      await applyVideoEvent(
        db,
        videoId,
        { type: "render_completed" },
        { actor: "test", at: clock.now() },
      );
      const { artifact: render } = await saveArtifact(db, {
        videoId,
        kind: "render",
        variant: "9:16",
        storageKey: "demo.mp4",
        createdBy: "test",
        content: {
          aspect: "9:16",
          storageKey: "demo.mp4",
          width: 270,
          height: 480,
          fps: 30,
          durationMs: 4000,
          videoCodec: "h264",
          audioCodec: "aac",
          sizeBytes: size,
          loudnessLufs: -14,
          scenes: [],
        },
      });
      const { artifact: pkg } = await saveArtifact(db, {
        videoId,
        kind: "package",
        createdBy: "packager",
        content: {
          title: "Private YT upload",
          description: "desc " + marker(videoId + ":youtube"),
          tags: ["t"],
          caption: "cap " + marker(videoId + ":instagram"),
          styleVersion: "v1",
          thumbnailKey: "cover.jpg",
          renders: {
            youtube: { aspect: "9:16", id: render.id, version: render.version },
            instagram: { aspect: "9:16", id: render.id, version: render.version },
          },
        },
      });
      await db.query(
        "INSERT INTO reviews(video_id, attempt, package_artifact_id, scores, min_score, verdict, summary, reviewer, mode, reviewer_kind) VALUES ($1, 1, $2, $3::jsonb, 5, 'pass', 'ok', 'fixture', 'dry_run', 'fixture')",
        [videoId, pkg.id, JSON.stringify(PASSING_SCORES)],
      );
      await applyVideoEvent(
        db,
        videoId,
        { type: "package_built" },
        { actor: "packager", at: clock.now() },
      );
      await applyVideoEvent(
        db,
        videoId,
        { type: "review_recorded" },
        { actor: "reviewer", at: clock.now() },
      );
      await applyVideoEvent(
        db,
        videoId,
        { type: "review_passed" },
        { actor: "reviewer", at: clock.now() },
      );
      const acct = (
        await db.query<{ id: string }>(
          "INSERT INTO accounts(brand_id, platform, mode, status) VALUES ($1, 'youtube', 'dry_run', 'active') RETURNING id",
          [DEMO_BRAND_ID],
        )
      ).rows[0]!.id;
      await db.query(
        `INSERT INTO publications(video_id, account_id, platform, idempotency_key, slot_at, weekday, slot_kind, style_version, mode, package_id, render_id, status, status_reason, private_id)
       VALUES ($1, $2, 'youtube', $3, $4, 1, 'slot', 'v1', 'dry_run', $5, $5, 'held', 'unpublished', 'yt-priv-123')`,
        [videoId, acct, videoId + ":youtube", clock.now(), pkg.id],
      );
      await applyVideoEvent(
        db,
        videoId,
        { type: "slot_assigned" },
        { actor: "scheduler", at: clock.now() },
      );
      await applyVideoEvent(
        db,
        videoId,
        { type: "escalated", reason: "publish_unconfirmed" },
        { actor: "publisher", at: clock.now() },
      );
      await decideVideo(db, videoId, { type: "release", to: "approved" }, clock.now());
      const pub = (await publication(db, videoId + ":youtube"))!;
      expect(pub.status).not.toBe("cancelled");
      expect((await listPublications(db, videoId)).length).toBe(1);
      expect((await getVideo(db, videoId))?.state).toBe("approved");
    },
  );

  // Positive control: a footage video with no passing review cannot be released to reviewed.
  it("prevents a filmed video from reaching reviewed or scheduled without a passing review", async () => {
    const { videoId } = await createVideo(
      db,
      { brandId: DEMO_BRAND_ID, topic: "Unreviewed clip", sensitive: false },
      { actor: "operator", at: clock.now() },
    );
    await setVideoOrigin(db, videoId, "footage");
    await applyVideoEvent(
      db,
      videoId,
      { type: "topic_approved" },
      { actor: "operator", at: clock.now() },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "script_written" },
      { actor: "editor", at: clock.now() },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "scenes_planned" },
      { actor: "editor", at: clock.now() },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "render_completed" },
      { actor: "editor", at: clock.now() },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "package_built" },
      { actor: "packager", at: clock.now() },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "operator_correction" },
      { actor: "reviewer", at: clock.now() },
    );
    expect((await operatorActions(db, videoId)).approve).toBeNull();
    await expect(
      applyVideoEvent(
        db,
        videoId,
        { type: "human_released", to: "reviewed" },
        { actor: "operator", at: clock.now() },
      ),
    ).rejects.toThrow();
  });

  // Positive control: demoOptions + dry_run review never substitutes a fixture reviewer in live mode.
  it("refuses to assess a video in live mode with fixture agents", async () => {
    const id = await createVideoAt(db, "approved", { brandId: DEMO_BRAND_ID });
    await demoRender(rt, id, 50);
    const scriptRow = (await getLatestArtifact(db, id, "script"))!;
    const planRow = (await getLatestArtifact(db, id, "scene_plan"))!;
    const captionsRow = (await getLatestArtifact(db, id, "captions"))!;
    const renderRow = (await getLatestArtifact(db, id, "render", "9:16"))!;
    const sig = [scriptRow.id, planRow.id, captionsRow.id, renderRow.id, undefined].join("/");
    const { artifact: pkg } = await saveArtifact(db, {
      videoId: id,
      kind: "package",
      createdBy: "packager",
      meta: { signature: sig },
      content: {
        title: "Kestrel pricing",
        description: "Rates cut 50%",
        caption: "Rates cut 50%",
        summary: "Rates cut 50%",
        tags: ["kestrel"],
        hashtags: ["#kestrel"],
        titles: Array.from({ length: 10 }, (_, i) => ({
          title: i === 0 ? "Kestrel pricing" : `Kestrel pricing ${i}`,
          score: 90 - i,
        })),
        thumbnails: ["Cut A", "Cut B", "Cut C"],
        thumbnailKey: "c0.png",
        thumbnailKeys: ["c0.png", "c1.png", "c2.png"],
        styleVersion: "news-v1",
        renders: {
          instagram: { aspect: "9:16", id: renderRow.id, version: renderRow.version },
          youtube: { aspect: "9:16", id: renderRow.id, version: renderRow.version },
        },
      },
    });
    await applyVideoEvent(
      db,
      id,
      { type: "package_built" },
      { actor: "packager", at: clock.now() },
    );
    const eventId = (
      await db.query<{ id: number }>(
        "SELECT id FROM video_events WHERE video_id=$1 ORDER BY id DESC LIMIT 1",
        [id],
      )
    ).rows[0]!.id;
    const liveRt = await createRuntime(
      { PUBLISH_MODE: "live", AGENT_MODE: "fixture" },
      { db, clock, store: rt.store, agents: rt.agents },
    );
    const acts = createReviewActivities(liveRt, demoOptions);
    const result = await acts.assessVideo({ videoId: id, eventId, packageId: pkg.id });
    expect("hold" in result && result.hold === "reviewer_unavailable").toBe(true);
  });
});
