import { stat } from "node:fs/promises";
import { join } from "node:path";
import { TARGET_LUFS, type RenderedVideo } from "@studio/core";
import type { ObjectStore } from "@studio/storage";
import { measureLoudness, preflight } from "@studio/media";
import { ffmpeg } from "@studio/media/ffmpeg";

const MAX_FRAMES = 40;

/** Check the actual files, and sample the middle of rendered scenes, evenly when there are many. */
export async function inspectMedia(store: ObjectStore, renders: RenderedVideo[], dir: string) {
  const frames: string[] = [];
  const quality: string[] = [];
  for (const render of renders) {
    const vertical = render.aspect === "9:16";
    const file = join(dir, vertical ? "portrait.mp4" : "landscape.mp4");
    await store.getToFile(render.storageKey, file);
    const targets = vertical
      ? (["instagram_reels", ...(renders.length === 1 ? ["youtube_shorts" as const] : [])] as const)
      : (["youtube_long"] as const);
    for (const target of targets) {
      const { info, errors } = await preflight(file, target);
      quality.push(...errors.map((e) => target + ": " + e));
      if (Math.abs(info.aspectRatio - (vertical ? 9 / 16 : 16 / 9)) > 0.001)
        quality.push(target + ": wrong aspect ratio");
      if (Math.abs(info.durationMs - render.durationMs) > 250)
        quality.push(target + ": duration differs from render");
    }
    const lufs = await measureLoudness(file);
    if (!Number.isFinite(lufs) || Math.abs(lufs - TARGET_LUFS) > 1)
      quality.push(`${render.aspect} loudness ${lufs} LUFS, expected ${TARGET_LUFS} ±1.`);
    // A film has far more scenes than a reviewer can look at. Production already checked each one.
    const step = Math.ceil(render.scenes.length / MAX_FRAMES);
    for (const scene of render.scenes.filter((_, i) => i % step === 0)) {
      const path = join(dir, `sample-${frames.length}.png`);
      // https://ffmpeg.org/ffmpeg.html#Main-options
      await ffmpeg([
        "-ss",
        String((scene.startMs + scene.endMs) / 2000),
        "-i",
        file,
        "-frames:v",
        "1",
        "-vf",
        "scale=640:640:force_original_aspect_ratio=decrease",
        path,
      ]);
      // FFmpeg can exit successfully after seeking past the last frame.
      if (!(await stat(path).catch(() => undefined))?.size) {
        quality.push(render.aspect + ": missing frame for " + scene.sceneId);
        continue;
      }
      frames.push(path);
    }
  }
  return { frames, quality };
}
