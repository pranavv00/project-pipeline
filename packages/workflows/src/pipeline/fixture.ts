import { stat } from "node:fs/promises";
import { join } from "node:path";
import { vi } from "vitest";
import { createOfflineRunner, type AgentRequest } from "@studio/agents";
import { ManualClock, RenderedVideo, ReviewAnswer, type ReviewCheck } from "@studio/core";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import draft from "../../../agents/fixtures/agents/packager/en_Kestrel_pricing-e8cfc0e419.json";
import pass from "../../../agents/fixtures/agents/reviewer/How_Kestrel_changed_its_hosted_pricing-a98a6c8978-29a9409c.json";
import { ffmpeg } from "../../../media/src/ffmpeg/run";
import { fixture } from "../../../publisher/src/simulation";
import type { RenderRequest } from "../../../render/src/driver/index";
import { createRuntime } from "../runtime";
import { demoOptions } from "../review/demo";
import { runResearch } from "../local";

/**
 * Script review verdicts and substitute encoded test media for browser rendering.
 * With `recorded`, the packager and reviewer replay their recordings instead.
 */
export async function setup(
  dir: string,
  failures: ReviewCheck[] = [],
  automatic = true,
  recorded = false,
) {
  const db = await createTestDb();
  const clock = new ManualClock("2026-12-21T01:00:00Z");
  const agents = createOfflineRunner({
    db,
    clock,
    script: recorded
      ? {}
      : {
          packager: Array.from({ length: 4 }, () => ({ output: draft })),
          reviewer: [
            ...failures.map((check) => {
              const output = ReviewAnswer.parse(pass);
              output.scores[check] = { score: 2, reason: "Repair " + check };
              return { output };
            }),
            { output: pass },
          ],
        },
  });
  const run = agents.run.bind(agents);
  agents.run = <T>(request: AgentRequest<T>) => {
    if (request.role !== "vision_check") return run(request);
    const aspect = request.prompt.startsWith("Aspect 9:16") ? "9:16" : "16:9";
    const scenes = Array.from(request.prompt.matchAll(/"sceneId":"(S[0-9]+)"/g), ([, sceneId]) => ({
      sceneId,
      ok: true,
      issues: [],
    }));
    return run({ ...request, offline: () => request.schema.parse({ aspect, scenes }) });
  };
  const rt = await createRuntime({}, { db, clock, agents, store: new DiskStore(dir) });
  if (automatic) await db.query("UPDATE brands SET autonomy_mode='automatic' WHERE slug='demo'");
  const slate = await runResearch(rt, { brandSlug: "demo" });
  const id = slate.ideas.find(
    (i) => i.status === "approved" || i.status === "awaiting_operator",
  )!.videoId;
  await fixture(dir);
  // Small encoded clips still go through the publisher's real preflight.
  await ffmpeg([
    "-i",
    join(dir, "demo.mp4"),
    "-vf",
    "transpose=1",
    "-c:a",
    "copy",
    "-movflags",
    "+faststart",
    "-use_editlist",
    "0",
    join(dir, "wide.mp4"),
  ]);
  const driver = vi.fn(async ({ inputs, store }: RenderRequest) =>
    Promise.all(
      inputs.map(async (input) => {
        const portrait = input.aspect === "9:16";
        const storageKey = portrait ? "demo.mp4" : "wide.mp4";
        const stills = await Promise.all(
          input.scenes.map(async ({ id: sceneId }) => {
            await store.put(sceneId, Buffer.from("still"));
            return { sceneId, storageKey: sceneId };
          }),
        );
        return {
          stills,
          video: RenderedVideo.parse({
            aspect: input.aspect,
            width: portrait ? 270 : 480,
            height: portrait ? 480 : 270,
            storageKey,
            fps: 30,
            durationMs: 4000,
            videoCodec: "h264",
            audioCodec: "aac",
            sizeBytes: (await stat(join(dir, storageKey))).size,
            loudnessLufs: -14,
            scenes: [{ sceneId: "S1", startMs: 0, endMs: 4000 }],
          }),
        };
      }),
    ),
  );
  const options = {
    wait: (at: number) => {
      clock.set(new Date(at));
      return Promise.resolve(true);
    },
    brainRoot: dir,
    production: { driver },
    review: {
      ...demoOptions,
      inspect: () => Promise.resolve({ frames: ["sample.png"], quality: [] }),
    },
  };
  return { rt, id, options, driver, clock };
}
