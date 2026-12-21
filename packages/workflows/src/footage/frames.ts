import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { Cutaway } from "@studio/core";
import { ffmpeg } from "@studio/media/ffmpeg";
import { counterProgressAtMs } from "@studio/render/reel";

export interface BeatFrame {
  sceneId: string;
  /** Edit time of the frame to take, in ms. */
  atMs: number;
}

/** One frame time per beat scene, moved past any stat counter still counting. */
export function beatFrameTimes(
  plan: { cutaways: readonly Cutaway[]; cutDurationMs: number },
  scenes: readonly { sceneId: string; startMs: number; endMs: number }[],
): BeatFrame[] {
  return scenes.map((scene) => {
    let t = Math.round((scene.startMs + scene.endMs) / 2);
    for (const c of plan.cutaways) {
      if (
        c.graphic === "stat" &&
        c.startMs <= t &&
        t < c.endMs &&
        counterProgressAtMs(c.startMs, c.endMs, t) < 1
      ) {
        t = c.startMs + 850;
      }
    }
    t = Math.max(0, Math.min(t, plan.cutDurationMs - 34));
    return { sceneId: scene.sceneId, atMs: t };
  });
}

/** Write one PNG per frame time from a video file; width null keeps the full size. */
export async function extractFrames(
  file: string,
  frames: readonly BeatFrame[],
  dir: string,
  width: number | null,
): Promise<{ sceneId: string; path: string }[]> {
  const out: { sceneId: string; path: string }[] = [];
  for (const frame of frames) {
    const path = join(dir, "beat-" + frame.sceneId + ".png");
    await ffmpeg([
      "-v",
      "error",
      "-ss",
      String(frame.atMs / 1000),
      "-i",
      file,
      "-frames:v",
      "1",
      ...(width ? ["-vf", `scale=${width}:${width}:force_original_aspect_ratio=decrease`] : []),
      path,
    ]);
    const info = await stat(path).catch(() => null);
    if (!info || info.size === 0) {
      throw new Error("No frame at " + frame.atMs + " ms for " + frame.sceneId);
    }
    out.push({ sceneId: frame.sceneId, path });
  }
  return out;
}
