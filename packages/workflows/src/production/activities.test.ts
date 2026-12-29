import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import {
  ManualClock,
  RENDER_SIZES,
  RenderedVideo,
  type FrameCheck,
  type VideoId,
} from "@studio/core";
import {
  applyVideoEvent,
  createVideo,
  getBrandBySlug,
  getVideo,
  getVideoProgress,
  listArtifacts,
} from "@studio/db";
import { createTestDb, recordTestReview } from "@studio/db/testing";
import {
  AgentOutputError,
  OverBudgetError,
  allowRehearsalScripts,
  type AgentRequest,
} from "@studio/agents";
import { DiskStore } from "@studio/storage";
import { ffmpeg, temporary } from "@studio/media/ffmpeg";
import type { RenderRequest } from "@studio/render/driver";
import { createRuntime, type Runtime } from "../runtime";
import { decideVideo } from "../publishing/operator";
import { runProduction } from "./local";
import { createProductionActivities } from "./activities";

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
      await work(rt);
    } finally {
      await db.close();
    }
  });
}

async function driver({ inputs, prefix, store }: RenderRequest) {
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

/** The test driver writes placeholder stills, so answer the frame check without reading them. */
function passFrames(run: Runtime["agents"]["run"]): Runtime["agents"]["run"] {
  return (request) => {
    if (request.role !== "vision_check") return run(request);
    const scenes = Array.from(request.prompt.matchAll(/"sceneId":"(S\d+)"/g), ([, sceneId]) => ({
      sceneId,
      ok: true,
      issues: [],
    }));
    const aspect = request.prompt.startsWith("Aspect 9:16") ? "9:16" : "16:9";
    return run({ ...request, offline: () => request.schema.parse({ aspect, scenes }) });
  };
}

it("replays even a repaired production without new artifacts, events, progress, agent runs or uploads", async () => {
  await testRuntime(async (rt) => {
    const render = vi.fn(driver);
    const run = rt.agents.run.bind(rt.agents);
    let checks = 0;
    rt.agents.run = <T>(request: AgentRequest<T>) => {
      if (request.role !== "vision_check") return run(request);
      const data: FrameCheck["aspect"] = request.prompt.startsWith("Aspect 9:16") ? "9:16" : "16:9";
      const fail = checks++ === 0;
      const scenes = Array.from(
        request.prompt.matchAll(/"sceneId":"(S\d+)"/g),
        ([, sceneId], i) => ({
          sceneId,
          ok: !fail || i > 0,
          issues: fail && i === 0 ? [{ kind: "low_contrast", detail: "Lighten the title" }] : [],
        }),
      );
      expect(request.images).toHaveLength(scenes.length);
      return run({ ...request, offline: () => request.schema.parse({ aspect: data, scenes }) });
    };
    const result = await runProduction(rt, {
      brandSlug: "demo",
      topic: "Testing a coding tool",
      driver: render,
    });
    const { videoId } = result;
    if (result.state === "needs_human") throw new Error(result.detail);
    const snapshot = async () => ({
      artifacts: await listArtifacts(rt.db, videoId),
      progress: await getVideoProgress(rt.db, videoId),
      events: (
        await rt.db.query("SELECT * FROM video_events WHERE video_id=$1 ORDER BY id", [videoId])
      ).rows,
      runs: (await rt.db.query("SELECT count(*) FROM agent_runs WHERE video_id=$1", [videoId]))
        .rows,
    });
    const original = await snapshot();
    const plans = original.artifacts.filter((a) => a.kind === "scene_plan");
    expect(plans).toHaveLength(2);
    expect(plans[0]?.meta).toMatchObject({
      tokens: { name: "Tech in 24" },
      spec: { aspects: ["9:16", "16:9"] },
    });
    expect(original.events).toContainEqual(
      expect.objectContaining({ event: { type: "visual_check_failed" } }),
    );
    expect(original.events.every((event) => !!event.idempotency_key)).toBe(true);
    expect(original.progress?.stage).toBe("rendered");
    const upload = vi.spyOn(rt.store, "put");
    expect(await runProduction(rt, { brandSlug: "demo", videoId, driver: render })).toEqual(result);
    expect(await snapshot()).toEqual(original);
    expect(render).toHaveBeenCalledTimes(2);
    expect(checks).toBe(4);
    expect(upload).not.toHaveBeenCalled();
  });
});

it("records sensitive, budget and invalid-answer holds once, with readable detail", async () => {
  await testRuntime(async (rt) => {
    async function assertHeld(videoId: VideoId) {
      const video = await getVideo(rt.db, videoId);
      expect(video?.state).toBe("needs_human");
      expect(video?.stateDetail).toBeTruthy();
      expect((await getVideoProgress(rt.db, videoId))?.activity).toBe(video?.stateDetail);
    }
    const sensitive = await runProduction(rt, { brandSlug: "demo", topic: "Election results" });
    expect(sensitive).toMatchObject({ reason: "sensitive_topic" });
    await assertHeld(sensitive.videoId);
    for (const error of [
      new OverBudgetError("writer", {}, "token limit"),
      new AgentOutputError("writer", 3, "bad script"),
    ]) {
      const run = vi.fn(() => Promise.reject(error));
      rt.agents.run = run;
      const result = await runProduction(rt, {
        brandSlug: "demo",
        topic: "Try this device " + error.name,
      });
      if (result.state !== "needs_human") throw new Error("Expected a hold");
      expect(result.reason).toBe(
        error instanceof OverBudgetError ? "budget_exceeded" : "stage_failed",
      );
      expect(run).toHaveBeenCalledOnce();
      if (result.reason !== "stage_failed" && result.reason !== "budget_exceeded")
        throw new Error("Unexpected production hold");
      await createProductionActivities(rt).hold({ ...result, reason: result.reason });
      await assertHeld(result.videoId);
    }
  });
});

it("takes the next approved video once and holds it after repeated driver failures", async () => {
  await testRuntime(async (rt) => {
    const brand = await getBrandBySlug(rt.db, "demo");
    const at = rt.clock.now();
    const { videoId } = await createVideo(
      rt.db,
      {
        brandId: brand!.id,
        topic: "A coding tool for small teams",
      },
      { actor: "operator", at },
    );
    await applyVideoEvent(
      rt.db,
      videoId,
      { type: "topic_approved" },
      {
        actor: "operator",
        at,
        idempotencyKey: "test:approve",
      },
    );
    const render = vi.fn(() => Promise.reject(new Error("Encoder stalled")));
    const options = { brandSlug: "demo", driver: render, retry: { attempts: 3, backoffMs: 0 } };
    const [next, named] = await Promise.all([
      runProduction(rt, options),
      runProduction(rt, { ...options, videoId }),
    ]);
    expect(next).toEqual(named);
    expect(next).toMatchObject({ videoId, state: "needs_human", reason: "stage_failed" });
    expect(render).toHaveBeenCalledTimes(3);
    const video = await getVideo(rt.db, videoId);
    expect(video?.stateDetail).toContain("Encoder stalled");
    expect((await getVideoProgress(rt.db, videoId))?.activity).toBe(video?.stateDetail);
  });
});

it("makes a sensitive topic once the operator approves it, and asks again after a send-back", async () => {
  await testRuntime(async (rt) => {
    const options = { brandSlug: "demo", driver };
    const held = await runProduction(rt, { ...options, topic: "Election results" });
    expect(held).toMatchObject({ state: "needs_human", reason: "sensitive_topic" });
    const { videoId } = held;
    rt.agents.run = passFrames(rt.agents.run.bind(rt.agents));
    await decideVideo(rt.db, videoId, { type: "approve" }, rt.clock.now());
    // A later hold for another reason does not take the yes back.
    const hold = { type: "escalated", reason: "budget_exceeded" } as const;
    await applyVideoEvent(rt.db, videoId, hold, { actor: "test", at: rt.clock.now() });
    await decideVideo(rt.db, videoId, { type: "release", to: "approved" }, rt.clock.now());
    expect(await runProduction(rt, { ...options, videoId })).toMatchObject({
      state: "rendered",
    });
    expect((await getVideo(rt.db, videoId))?.sensitive).toBe(true);
    const opts = { actor: "test", at: rt.clock.now() };
    await applyVideoEvent(rt.db, videoId, { type: "package_built" }, opts);
    await recordTestReview(rt.db, videoId);
    await applyVideoEvent(rt.db, videoId, { type: "review_sent_back", to: "writer" }, opts);
    expect(await runProduction(rt, { ...options, videoId })).toMatchObject({
      state: "needs_human",
      reason: "sensitive_topic",
    });
  });
});

it("shows a live frame check stills of at most 960 px, and a recorded one the full size", async () => {
  await testRuntime(async (rt) => {
    const sizes: number[] = [];
    const full = async (request: RenderRequest) => {
      const deliveries = await driver(request);
      for (const { video, stills } of deliveries)
        for (const { storageKey } of stills)
          await temporary(async (dir) => {
            const file = join(dir, "still.png");
            const source = `testsrc2=size=${video.width}x${video.height}`;
            await ffmpeg(["-v", "error", "-f", "lavfi", "-i", source, "-frames:v", "1", file]);
            await rt.store.putFile(storageKey, file, { contentType: "image/png" });
          });
      return deliveries;
    };
    const { agents } = rt;
    const run = passFrames(agents.run.bind(agents));
    const watched: Runtime["agents"]["run"] = async (request) => {
      if (request.role === "vision_check")
        for (const path of request.images ?? []) {
          // A PNG's width and height are the first two numbers of its header.
          const header = await readFile(path);
          sizes.push(Math.max(header.readUInt32BE(16), header.readUInt32BE(20)));
        }
      return run(request);
    };
    for (const [mode, size] of [
      ["live", 960],
      ["fixture", 1920],
    ] as const) {
      sizes.length = 0;
      const topic = "Testing a coding tool " + mode;
      const result = await runProduction(
        { ...rt, agents: { ...agents, mode, run: watched } },
        { brandSlug: "demo", topic, driver: full },
      );
      expect(result.state).toBe("rendered");
      expect(new Set(sizes)).toEqual(new Set([size]));
    }
  });
});

/** What the prompt says as an instruction, with every data block taken out. */
const instructions = (prompt: string) => prompt.replace(/<data [\s\S]*?<\/data>/g, "");

it("gives the operator's note as an instruction and the review's words as data", async () => {
  await testRuntime(async (rt) => {
    const options = { brandSlug: "demo", driver };
    const run = passFrames(rt.agents.run.bind(rt.agents));
    const seen: AgentRequest<unknown>[] = [];
    rt.agents.run = (request) => {
      seen.push(request as AgentRequest<unknown>);
      return run(request);
    };
    const { videoId } = await runProduction(rt, { ...options, topic: "Testing a coding tool" });
    const opts = { actor: "test", at: rt.clock.now() };
    await applyVideoEvent(rt.db, videoId, { type: "package_built" }, opts);
    await recordTestReview(rt.db, videoId);
    const detail = "The close is weak";
    await applyVideoEvent(
      rt.db,
      videoId,
      { type: "review_sent_back", to: "writer" },
      { ...opts, detail },
    );
    await applyVideoEvent(rt.db, videoId, { type: "escalated", reason: "stage_failed" }, opts);
    seen.length = 0;
    const note = "Open on the price";
    await decideVideo(rt.db, videoId, { type: "release", to: "approved", note }, rt.clock.now());
    expect(await runProduction(rt, { ...options, videoId })).toMatchObject({ state: "rendered" });
    expect(seen.map((r) => r.role)).toEqual([
      "writer",
      "scene_planner",
      "vision_check",
      "vision_check",
    ]);
    for (const { prompt } of seen) {
      expect(instructions(prompt)).toContain(note);
      expect(prompt).toContain(detail);
      expect(instructions(prompt)).not.toContain(detail);
    }
  });
});
