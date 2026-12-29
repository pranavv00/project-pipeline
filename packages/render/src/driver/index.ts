import { join, resolve } from "node:path";
import { RENDER_SIZES, RenderedVideo, type RenderInput } from "@studio/core";
import {
  concatVideos,
  measureLoudness,
  mixNarration,
  muxAudio,
  normalizeLoudness,
  preflight,
  ScoreEngine,
  type Destination,
} from "@studio/media";
import { scorePlanForShort } from "@studio/core/score";
import { temporary } from "@studio/media/ffmpeg";
import type { ObjectStore } from "@studio/storage";
import {
  pictureHash,
  checkpoint,
  timed,
  RenderTimeout,
  sceneOwner,
  sweepScenes,
} from "./checkpoint";
import { remotionRenderer, type Renderer } from "./renderer";

export interface Delivery {
  video: RenderedVideo;
  stills: { sceneId: string; storageKey: string }[];
}
export interface RenderRequest {
  inputs: RenderInput[];
  audioKey: string;
  /** Changes when the same plan must be drawn afresh, so a repair never reuses a faulty scene. */
  redraw?: string;
  prefix: string;
  store: ObjectStore;
  cacheDir?: string;
  timeoutMs?: number;
  progress?: (line: string) => Promise<void>;
}

/**
 * Render each requested aspect, sharing one bundle, browser and normalized soundtrack. Finished
 * scenes stay in the cache for a repair until `retireScenes`, or a week without use.
 */
export async function renderProduction(
  request: RenderRequest,
  renderer?: Renderer,
): Promise<Delivery[]> {
  const {
    inputs,
    audioKey,
    prefix,
    store,
    timeoutMs = 180000,
    cacheDir = ".studio/scenes",
  } = request;
  await sweepScenes(cacheDir);
  return temporary(async (dir) => {
    const voice = join(dir, "voice.wav"),
      bed = join(dir, "music.wav"),
      mix = join(dir, "mix.wav"),
      sound = join(dir, "sound.wav");
    await store.getToFile(audioKey, voice);
    await new ScoreEngine().generate(
      scorePlanForShort(inputs[0]!.scenes, inputs[0]!.durationMs),
      bed,
    );
    await mixNarration(voice, bed, mix);
    await normalizeLoudness(mix, sound);
    // Every attempt at videos/<id>/production/... shares the scenes that `retireScenes(id)` drops.
    const owner = sceneOwner(prefix.split("/production/")[0]!.replace(/^videos\//, ""));
    const fingerprint = (await pictureHash()) + (request.redraw ?? "");
    const session = renderer ?? remotionRenderer();
    const deliveries: Delivery[] = [];
    try {
      await timed(session, { kind: "bundle", directory: join(dir, "bundle") }, timeoutMs);
      for (const input of inputs) {
        const { aspect, scenes } = input;
        const root = prefix + "/" + aspect.replace(":", "x");
        const clips: string[] = [];
        const stills: Delivery["stills"] = [];
        for (const [index] of scenes.entries()) {
          await request.progress?.(`Rendering ${aspect} scene ${index + 1} of ${scenes.length}`);
          const { video, still, sceneId } = await checkpoint(
            session,
            input,
            index,
            resolve(cacheDir),
            timeoutMs,
            fingerprint,
            owner,
          );
          clips.push(video);
          const storageKey = root + "/scene-" + (index + 1) + ".png";
          await store.putFile(storageKey, still, { contentType: "image/png" });
          stills.push({ sceneId, storageKey });
        }
        await request.progress?.("Joining and checking " + aspect);
        const picture = join(dir, "picture.mp4"),
          output = join(dir, "final.mp4");
        await concatVideos(clips, picture);
        await muxAudio(picture, sound, output);
        const targets: Destination[] =
          aspect === "9:16" ? ["instagram_reels", "youtube_shorts"] : ["youtube_long"];
        const checks = await Promise.all(targets.map((target) => preflight(output, target)));
        for (const check of checks)
          if (!check.ok) throw new Error(`Preflight ${aspect}: ${check.errors.join(", ")}`);
        const { info } = checks[0]!;
        const size = RENDER_SIZES[aspect];
        if (
          info.width !== size.width ||
          info.height !== size.height ||
          Math.abs(info.durationMs - input.durationMs) > 150
        )
          throw new Error("Unexpected dimensions or duration for " + aspect);
        const storageKey = root + "/video.mp4";
        const video = RenderedVideo.parse({
          ...info,
          storageKey,
          aspect,
          loudnessLufs: await measureLoudness(output),
          scenes: scenes.map(({ id, startMs, endMs }) => ({ sceneId: id, startMs, endMs })),
        });
        await store.putFile(storageKey, output, { contentType: "video/mp4" });
        deliveries.push({ video, stills });
      }
      await timed(session, { kind: "close" }, timeoutMs);
      return deliveries;
    } catch (error) {
      if (!(error instanceof RenderTimeout)) session.kill();
      throw error;
    }
  });
}

export {
  renderReel,
  remotionReelRenderer,
  type ReelRenderer,
  type RenderReelRequest,
  type RenderReelResult,
} from "./reel";
export * from "./film";
export { retireScenes } from "./checkpoint";
export { LOOK_PACKS } from "../looks/registry";
