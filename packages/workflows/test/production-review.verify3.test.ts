import { expect, it } from "vitest";
import { allowRehearsalScripts, createOfflineRunner, type AgentRequest } from "@studio/agents";
import {
  ManualClock,
  RENDER_SIZES,
  RenderedVideo,
  ReviewAnswer,
  FrameCheck,
  type ReviewCheck,
  type VideoId,
} from "@studio/core";
import {
  applyVideoEvent,
  createVideo,
  DEMO_BRAND_ID,
  getLatestArtifact,
  getVideo,
  listArtifacts,
  listReviews,
  saveArtifact,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { temporary } from "../../media/src/ffmpeg/run";
import type { RenderRequest } from "../../render/src/driver/index";
import packagerAnswer from "../../agents/fixtures/agents/packager/en_Kestrel_pricing-e8cfc0e419.json";
import reviewerAnswer from "../../agents/fixtures/agents/reviewer/How_Kestrel_changed_its_hosted_pricing-a98a6c8978-29a9409c.json";
import { createRuntime, type Runtime } from "../src/runtime";
import { runProduction } from "../src/production/local";
import { createReviewActivities, runReview, type ReviewOptions } from "../src/review/activities";
import { approved } from "../../publisher/src/contracts";
import { demoOptions, demoRender } from "../src/review/demo";

async function testRuntime(work: (rt: Runtime) => Promise<void>) {
  await temporary(async (dir) => {
    const db = await createTestDb();
    try {
      const rt = await createRuntime(
        {},
        { db, clock: new ManualClock("2026-12-21T08:00:00Z"), store: new DiskStore(dir) },
      );
      // These operator topics have no recorded script; rehearse one.
      allowRehearsalScripts(rt.agents);
      // Every frame passes the vision check, so production itself completes.
      const run = rt.agents.run.bind(rt.agents);
      rt.agents.run = <T>(request: AgentRequest<T>) => {
        if (request.role !== "vision_check") return run(request);
        const aspect: FrameCheck["aspect"] = request.prompt.startsWith("Aspect 9:16")
          ? "9:16"
          : "16:9";
        const scenes = Array.from(request.prompt.matchAll(/"sceneId":"(S\d+)"/g), ([, id]) => ({
          sceneId: id!,
          ok: true,
          issues: [],
        }));
        return run({ ...request, offline: () => request.schema.parse({ aspect, scenes }) });
      };
      await work(rt);
    } finally {
      await db.close();
    }
  });
}

/** A driver that uploads placeholder files, as the production tests' own driver does. */
let failRender = false;
async function driver({ inputs, prefix, store }: RenderRequest) {
  if (failRender) throw new Error("Encoder stalled");
  return Promise.all(
    inputs.map(async (input) => {
      const root = prefix + "/" + input.aspect.replace(":", "x");
      const stills = await Promise.all(
        input.scenes.map(async (scene) => {
          const storageKey = root + "/" + scene.id + ".png";
          await store.put(storageKey, Buffer.from("image"));
          return { storageKey, sceneId: scene.id };
        }),
      );
      const storageKey = root + "/video.mp4";
      await store.put(storageKey, Buffer.from("movie"));
      const video = RenderedVideo.parse({
        ...RENDER_SIZES[input.aspect],
        aspect: input.aspect,
        storageKey,
        fps: input.fps,
        durationMs: input.durationMs,
        videoCodec: "h264",
        audioCodec: "aac",
        sizeBytes: 5,
        loudnessLufs: -14,
        scenes: input.scenes.map(({ id, startMs, endMs }) => ({ sceneId: id, startMs, endMs })),
      });
      return { video, stills };
    }),
  );
}

const reviewOptions: ReviewOptions = {
  ...demoOptions,
  readSource: () => Promise.resolve("Operator topic notes about a coding tool for teams."),
  inspect: () => Promise.resolve({ frames: ["sample.png"], quality: [] }),
};

function scriptedReview(rt: Runtime, low?: ReviewCheck) {
  const output = ReviewAnswer.parse({ ...reviewerAnswer, confident: true, thumbnail: 1 });
  if (low) output.scores[low] = { score: 2, reason: "Planted reason: repair " + low };
  return {
    ...rt,
    agents: createOfflineRunner({
      db: rt.db,
      clock: rt.clock,
      script: { packager: [{ output: packagerAnswer }], reviewer: [{ output }] },
    }),
  };
}

const retry = { attempts: 1, backoffMs: 0 };

async function produced(rt: Runtime): Promise<VideoId> {
  failRender = false;
  const result = await runProduction(rt, {
    brandSlug: "demo",
    topic: "A coding tool for small teams",
    driver,
    retry,
  });
  if (result.state !== "rendered") throw new Error(result.detail);
  return result.videoId;
}

it("remakes a video the reviewer sent back to the writer and moves it to rendered again", async () => {
  await testRuntime(async (rt) => {
    const videoId = await produced(rt);
    // The original plan and its frame repair each produced both aspect ratios.
    const before = await listArtifacts(rt.db, videoId);
    const portraitChecks = before
      .filter((a) => a.kind === "frame_check" && a.variant === "9:16")
      .map((a) => FrameCheck.parse(a.content).scenes.every((scene) => scene.ok));
    expect(portraitChecks).toEqual([false, true]);
    expect(before.filter((a) => a.kind === "scene_plan")).toHaveLength(2);
    expect(before.filter((a) => a.kind === "render")).toHaveLength(4);
    const sent = await runReview(scriptedReview(rt, "facts"), videoId, reviewOptions);
    expect(sent).toMatchObject({ to: "writer", state: "approved" });
    await runProduction(rt, { brandSlug: "demo", videoId, driver, retry });
    expect((await getVideo(rt.db, videoId))?.state).toBe("rendered");
    const renders = (await listArtifacts(rt.db, videoId)).filter((a) => a.kind === "render");
    // The writer send-back adds one fresh pair without replacing either earlier pair.
    for (const aspect of ["9:16", "16:9"]) {
      expect(renders.filter((a) => a.variant === aspect).map((a) => a.version)).toEqual([1, 2, 3]);
    }
    expect(renders).toHaveLength(6);
    expect(new Set(renders.map((a) => a.storageKey)).size).toBe(6);
  });
});

it("never reports a state the stored video is not in after a send-back", async () => {
  await testRuntime(async (rt) => {
    const videoId = await produced(rt);
    await runReview(scriptedReview(rt, "facts"), videoId, reviewOptions);
    const result = await runProduction(rt, { brandSlug: "demo", videoId, driver, retry });
    expect(result.state).toBe((await getVideo(rt.db, videoId))?.state);
  });
});

it("gives the rewriting writer the reviewer's reason and stores a new script", async () => {
  await testRuntime(async (rt) => {
    const videoId = await produced(rt);
    await runReview(scriptedReview(rt, "facts"), videoId, reviewOptions);
    (rt.clock as ManualClock).advance(1);
    await runProduction(rt, { brandSlug: "demo", videoId, driver, retry });
    const scripts = (await listArtifacts(rt.db, videoId)).filter((a) => a.kind === "script");
    expect(scripts).toHaveLength(2);
    const { rows } = await rt.db.query<{ input: { prompt: string } }>(
      "SELECT input FROM agent_runs WHERE role='writer' AND video_id=$1 ORDER BY started_at",
      [videoId],
    );
    expect(rows.at(-1)?.input.prompt).toContain("Planted reason");
    for (const role of ["scene_planner", "vision_check"]) {
      const runs = await rt.db.query<{ input: { prompt: string } }>(
        "SELECT input FROM agent_runs WHERE video_id=$1 AND role=$2 ORDER BY started_at",
        [videoId, role],
      );
      expect(runs.rows.at(-1)?.input.prompt).toContain("Planted reason");
    }
  });
});

it("holds a released video again when production fails a second time", async () => {
  await testRuntime(async (rt) => {
    failRender = true;
    const first = await runProduction(rt, {
      brandSlug: "demo",
      topic: "A coding tool for small teams",
      driver,
      retry,
    });
    expect(first.state).toBe("needs_human");
    const { videoId } = first;
    expect(await getVideo(rt.db, videoId)).toMatchObject({ state: "needs_human" });
    await applyVideoEvent(
      rt.db,
      videoId,
      { type: "human_released", to: "planned" },
      { actor: "operator", idempotencyKey: "verify3:release" },
    );
    const second = await runProduction(rt, { brandSlug: "demo", videoId, driver, retry });
    expect(second.state).toBe("needs_human");
    expect((await getVideo(rt.db, videoId))?.state).toBe("needs_human");
  });
});

it("fails closed to needs_human when the media inspection keeps throwing", async () => {
  await testRuntime(async (rt) => {
    const db = rt.db;
    await db.query("UPDATE brands SET autonomy_mode='automatic' WHERE id=$1", [DEMO_BRAND_ID]);
    const videoId = await produced(rt);
    await runReview(scriptedReview(rt), videoId, {
      ...reviewOptions,
      inspect: () => Promise.reject(new Error("render missing from storage")),
    }).catch(() => undefined);
    expect(await getVideo(db, videoId)).toMatchObject({ state: "needs_human" });
    expect((await getVideo(db, videoId))?.stateDetail).toContain("render missing from storage");
  });
});

it("charges packager and reviewer runs to the brand's daily budget", async () => {
  await testRuntime(async (rt) => {
    const videoId = await produced(rt);
    await runReview(scriptedReview(rt), videoId, reviewOptions);
    const { rows } = await rt.db.query<{ role: string; brand_id: string | null }>(
      "SELECT role, brand_id FROM agent_runs WHERE video_id=$1 AND role IN ('packager','reviewer')",
      [videoId],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.brand_id).toBe(DEMO_BRAND_ID);
  });
});

it("records one review and one package when two reviews of one video run at once", async () => {
  await testRuntime(async (rt) => {
    await rt.db.query("UPDATE brands SET autonomy_mode='automatic' WHERE id=$1", [DEMO_BRAND_ID]);
    const at = rt.clock.now();
    const { videoId } = await createVideo(
      rt.db,
      { brandId: DEMO_BRAND_ID, topic: "Kestrel" },
      {
        actor: "test",
        at,
      },
    );
    await applyVideoEvent(rt.db, videoId, { type: "topic_approved" }, { actor: "test", at });
    await demoRender(rt, videoId, 50);
    const opts = { ...demoOptions, inspect: reviewOptions.inspect };
    const results = await Promise.all([runReview(rt, videoId, opts), runReview(rt, videoId, opts)]);
    expect(results.filter((r) => r.state === "reviewed").length).toBeGreaterThanOrEqual(1);
    expect(await listReviews(rt.db, videoId)).toHaveLength(1);
    const packages = (await listArtifacts(rt.db, videoId)).filter((a) => a.kind === "package");
    expect(packages).toHaveLength(1);
    expect((await getVideo(rt.db, videoId))?.state).toBe("reviewed");
  });
});

async function kestrel(rt: Runtime) {
  await rt.db.query("UPDATE brands SET autonomy_mode='automatic' WHERE id=$1", [DEMO_BRAND_ID]);
  const at = rt.clock.now();
  const { videoId } = await createVideo(
    rt.db,
    { brandId: DEMO_BRAND_ID, topic: "Kestrel" },
    { actor: "test", at },
  );
  await applyVideoEvent(rt.db, videoId, { type: "topic_approved" }, { actor: "test", at });
  await demoRender(rt, videoId, 50);
  return videoId;
}
const kestrelOptions: ReviewOptions = { ...demoOptions, inspect: reviewOptions.inspect };

it("blocks a package whose summary copies a sentence from a cited source", async () => {
  await testRuntime(async (rt) => {
    const videoId = await kestrel(rt);
    const copied = {
      ...packagerAnswer,
      summary: "We released the weights for users to run it themselves or use our servers.",
    };
    const pass = ReviewAnswer.parse({ ...reviewerAnswer, confident: true, thumbnail: 1 });
    const agents = createOfflineRunner({
      db: rt.db,
      clock: rt.clock,
      script: { packager: [{ output: copied }], reviewer: [{ output: pass }] },
    });
    const result = await runReview({ ...rt, agents }, videoId, kestrelOptions);
    expect(result.state).not.toBe("reviewed");
  });
});

it("voids the approval when a render or the package is replaced after review", async () => {
  await testRuntime(async (rt) => {
    const videoId = await kestrel(rt);
    expect(await runReview(rt, videoId, kestrelOptions)).toMatchObject({ state: "reviewed" });
    expect(await approved(rt.db, videoId)).toBeDefined();
    const render = (await getLatestArtifact(rt.db, videoId, "render", "9:16"))!;
    await saveArtifact(rt.db, {
      videoId,
      kind: "render",
      variant: "9:16",
      storageKey: render.storageKey ?? undefined,
      content: render.content,
      createdBy: "test",
    });
    expect(await approved(rt.db, videoId)).toBeUndefined();

    const other = await kestrel(rt);
    await runReview(rt, other, kestrelOptions);
    const pkg = (await getLatestArtifact(rt.db, other, "package"))!;
    await saveArtifact(rt.db, {
      videoId: other,
      kind: "package",
      content: pkg.content,
      meta: pkg.meta,
      createdBy: "test",
    });
    expect(await approved(rt.db, other)).toBeUndefined();
    await expect(
      applyVideoEvent(rt.db, other, { type: "slot_assigned" }, { actor: "scheduler" }),
    ).rejects.toThrow(/replaced/);
  });
});

it("resumes a review that crashed after the assessment was stored without asking again", async () => {
  await testRuntime(async (rt) => {
    const videoId = await kestrel(rt);
    const acts = createReviewActivities(rt, kestrelOptions);
    const { rows } = await rt.db.query<{ id: number }>(
      "SELECT max(id) AS id FROM video_events WHERE video_id=$1",
      [videoId],
    );
    const pkg = await acts.buildPackage({ videoId, eventId: rows[0]!.id });
    if ("state" in pkg) throw new Error(pkg.detail);
    await acts.assessVideo(pkg);
    // Crash here. A fresh run starts from the latest event and must reuse the stored assessment.
    const resumed = await runReview(rt, videoId, kestrelOptions);
    expect(resumed).toMatchObject({ state: "reviewed", attempt: 1 });
    const runs = await rt.db.query(
      "SELECT 1 FROM agent_runs WHERE video_id=$1 AND role='reviewer'",
      [videoId],
    );
    expect(runs.rows).toHaveLength(1);
    expect(await listReviews(rt.db, videoId)).toHaveLength(1);
  });
});

it("makes one video when the same operator topic is produced twice", async () => {
  await testRuntime(async (rt) => {
    const first = await produced(rt);
    const second = await produced(rt);
    expect(second).toBe(first);
    const normalized = await runProduction(rt, {
      brandSlug: "demo",
      topic: "  A CODING tool   for small teams! ",
      driver,
      retry,
    });
    expect(normalized.videoId).toBe(first);
    const { rows } = await rt.db.query("SELECT 1 FROM videos WHERE topic=$1", [
      "A coding tool for small teams",
    ]);
    expect(rows).toHaveLength(1);
  });
});

it("holds a rendered video when thumbnail creation keeps throwing", async () => {
  await testRuntime(async (rt) => {
    const videoId = await kestrel(rt);
    let calls = 0;
    const result = await runReview(rt, videoId, {
      ...reviewOptions,
      thumbnails: () => {
        calls++;
        return Promise.reject(new Error("thumbnail crash"));
      },
    });
    expect(calls).toBe(3);
    expect(result).toMatchObject({ state: "needs_human", hold: "stage_failed" });
    expect((await getVideo(rt.db, videoId))?.stateDetail).toContain("thumbnail crash");
  });
});

it("checks Devanagari figures in thumbnail text", async () => {
  await testRuntime(async (rt) => {
    const videoId = await kestrel(rt);
    const draft = { ...packagerAnswer, thumbnails: ["९०% off", "The new rate", "What changed?"] };
    const agents = createOfflineRunner({
      db: rt.db,
      clock: rt.clock,
      script: {
        packager: [{ output: draft }],
        reviewer: [{ output: reviewerAnswer }],
      },
    });
    const result = await runReview({ ...rt, agents }, videoId, kestrelOptions);
    expect(result.detail).toContain("90%");
    expect(result.state).not.toBe("reviewed");
  });
});

it("refuses an in-place title edit between assessment and recording the verdict", async () => {
  await testRuntime(async (rt) => {
    const videoId = await kestrel(rt);
    const acts = createReviewActivities(rt, kestrelOptions);
    const { rows } = await rt.db.query<{ id: number }>(
      "SELECT max(id) AS id FROM video_events WHERE video_id=$1",
      [videoId],
    );
    const pkg = await acts.buildPackage({ videoId, eventId: rows[0]!.id });
    if ("state" in pkg) throw new Error(pkg.detail);
    const assessment = await acts.assessVideo(pkg);
    expect(assessment).toHaveProperty("answer");
    await rt.db.query(
      "UPDATE artifacts SET content=jsonb_set(content,'{title}',to_jsonb('Unreviewed'::text)) WHERE id=$1",
      [pkg.packageId],
    );
    expect(await acts.recordAndRoute(pkg, assessment)).toMatchObject({
      state: "needs_human",
      hold: "stage_failed",
    });
    expect(await listReviews(rt.db, videoId)).toEqual([]);
  });
});
