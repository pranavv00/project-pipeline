import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkFrames } from "@studio/agents";
import { CraftReport, EditPlan, ManualClock, RenderedVideo } from "@studio/core";
import { getLatestArtifact, getVideo } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { temporary } from "@studio/media/ffmpeg";
import { DiskStore } from "@studio/storage";
import { beatFrameTimes, extractFrames } from "../src/footage/frames";
import { approvedClip, DEMO_WORDS, makeClip, placedTranscriber } from "../src/footage/fixture";
import { runFootage } from "../src/footage/local";
import { demoOptions } from "../src/review/demo";
import { createRuntime } from "../src/runtime";

it("renders a real editorial reel with Remotion and passes render and frame checks", async () => {
  const dir = await mkdtemp(join(tmpdir(), "footage-real-render-"));
  const db = await createTestDb();
  try {
    const clock = new ManualClock("2026-12-21T08:00:00Z");
    const rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
    const clipPath = join(dir, "real-render.mp4");
    await makeClip(clipPath);
    const videoId = await approvedClip(rt, clipPath, { look: "editorial" });
    await runFootage(rt, videoId, {
      transcriber: placedTranscriber(DEMO_WORDS, join(dir, "real-render-tr.json")),
      cacheDir: join(dir, "chunks"),
      review: demoOptions,
    });
    const video = await getVideo(db, videoId);
    expect(
      video?.state === "packaged" ||
        (video?.state === "needs_human" && video.heldFrom === "packaged"),
      JSON.stringify({
        state: video?.state,
        heldFrom: video?.heldFrom,
        holdReason: video?.holdReason,
        stateDetail: video?.stateDetail,
      }),
    ).toBe(true);
    const renderCheckRow = await getLatestArtifact(db, videoId, "craft_check", "render:9:16");
    expect(renderCheckRow).toBeDefined();
    const renderReport = CraftReport.parse(renderCheckRow!.content);
    expect(renderReport.passed, JSON.stringify(renderReport.findings)).toBe(true);

    const render = RenderedVideo.parse(
      (await getLatestArtifact(db, videoId, "render", "9:16"))!.content,
    );
    const plan = EditPlan.parse((await getLatestArtifact(db, videoId, "edit_plan"))!.content);
    await temporary(async (tmp) => {
      const file = join(tmp, "video.mp4");
      await rt.store.getToFile(render.storageKey, file);
      const times = beatFrameTimes(
        { cutaways: plan.cutaways, cutDurationMs: plan.cut.cutDurationMs },
        render.scenes,
      );
      const extracted = await extractFrames(file, times, tmp, null);
      const checked = await checkFrames(rt.agents, {
        aspect: "9:16",
        frames: extracted.map((f) => ({
          sceneId: f.sceneId,
          component: "kinetic_captions",
          text: "frame",
          path: f.path,
        })),
      });
      expect(checked.scenes.every((s) => s.ok)).toBe(true);
    });
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 600_000);
