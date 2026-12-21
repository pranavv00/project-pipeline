import { fileURLToPath } from "node:url";
import { stat } from "node:fs/promises";
import { RenderedVideo, type VideoId } from "@studio/core";
import { renderProduction, type RenderRequest } from "../../../render/src/driver/index";
import { renderThumbnails } from "../../../render/src/thumbnails";
import type { PipelineOptions } from "../pipeline/activities";
import type { Runtime } from "../runtime";
import { art } from "./brands";

// Original studio slates encoded once with the bundled typefaces, H.264 and AAC.
// https://imagemagick.org/command-line-options/ and https://ffmpeg.org/ffmpeg.html
/** Bind per-style recordings or a full render, retaining real publisher preflight. */
export function media(
  rt: Runtime,
  id: VideoId,
  slug: string,
  style: string,
  full: boolean,
): PipelineOptions {
  const tokens = art(slug);
  const folder = slug === "demo" && style === "explainer-with-charts" ? "charts" : slug;
  const path = (name: string) =>
    fileURLToPath(new URL("./media/" + folder + "/" + name, import.meta.url));
  const covers = [0, 1, 2].map((i) => path(i + ".png"));
  async function driver(request: RenderRequest) {
    // Production resolves a bundled base. Snapshot the desk overrides before review.
    await rt.db.query(
      "UPDATE artifacts SET meta=meta || $2::jsonb WHERE video_id=$1 AND kind='scene_plan'",
      [id, JSON.stringify({ tokens, simulated: true })],
    );
    if (full)
      return renderProduction({
        ...request,
        inputs: request.inputs.map((input) => ({ ...input, tokens })),
      });
    const { store } = request;
    const still = "simulated/" + folder + "/still.png";
    if (!(await store.head(still))) await store.putFile(still, covers[0]!);
    return Promise.all(
      request.inputs.map(async (input) => {
        const tall = input.aspect === "9:16";
        const file = tall ? "tall.mp4" : "wide.mp4";
        const storageKey = "simulated/" + folder + "/" + file;
        if (!(await store.head(storageKey))) await store.putFile(storageKey, path(file));
        return {
          stills: input.scenes.map((s) => ({ sceneId: s.id, storageKey: still })),
          video: RenderedVideo.parse({
            aspect: input.aspect,
            width: tall ? 270 : 480,
            height: tall ? 480 : 270,
            storageKey,
            fps: 30,
            durationMs: 4000,
            videoCodec: "h264",
            audioCodec: "aac",
            sizeBytes: (await stat(path(file))).size,
            loudnessLufs: -14.9,
            scenes: [{ sceneId: "S1", startMs: 0, endMs: 4000 }],
          }),
        };
      }),
    );
  }
  return {
    production: { driver },
    review: full
      ? { thumbnails: (_, texts, dir) => renderThumbnails(tokens, texts, dir) }
      : {
          thumbnails: () => Promise.resolve(covers),
          inspect: () => Promise.resolve({ frames: [covers[0]!], quality: [] }),
        },
  };
}
