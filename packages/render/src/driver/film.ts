import { copyFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  applyLookPack,
  COMPONENT_PROPS,
  PARTS,
  RenderInput,
  RENDER_FPS,
  type AspectRatio,
  type ComponentId,
  type ComponentProps,
  type DesignTokens,
  type FilmPlan,
  type PartManifest,
  type Script,
  type TimedScene,
  type VoiceTrack,
} from "@studio/core";
import { concatVideos } from "@studio/media";
import { temporary } from "@studio/media/ffmpeg";
import { sceneFrames } from "../remotion/scene";
import { checkpoint, timed, pictureHash, RenderTimeout } from "./checkpoint";
import { remotionRenderer, type Renderer } from "./renderer";

/** Rebase each chapter at its nearest frame boundary so rounding never accumulates over a film. */
export function chapterInputs(
  film: FilmPlan,
  voice: VoiceTrack,
  brand: DesignTokens,
  language: Script["language"],
  aspect: AspectRatio,
): RenderInput[] {
  return film.chapters.flatMap(({ chapter, scenes, look }) => {
    const first = scenes[0];
    if (!first) return [];
    const offset = (Math.round((first.startMs * RENDER_FPS) / 1000) * 1000) / RENDER_FPS;
    const shift = <T extends { startMs: number; endMs: number }>(span: T): T => ({
      ...span,
      startMs: Math.max(0, span.startMs - offset),
      endMs: Math.max(0, span.endMs - offset),
    });
    const ids = new Set(scenes.flatMap((scene) => scene.lineIds));
    const lines = voice.lines
      .filter((line) => ids.has(line.lineId))
      .map((line) => ({
        ...shift(line),
        words: line.words.map(shift),
        captions: line.captions.map(shift),
      }));
    return RenderInput.parse({
      chapterId: chapter.id,
      aspect,
      language,
      fps: RENDER_FPS,
      captionStyle: "phrase_block",
      ...applyLookPack(brand, look),
      durationMs: scenes.at(-1)!.endMs - offset,
      lines,
      scenes: scenes.map(shift),
    });
  });
}

interface FilmRender {
  inputs: RenderInput[];
  output: string;
  stillsDir: string;
  cacheDir: string;
  timeoutMs?: number;
  renderer?: Renderer;
  progress?: (message: string) => void;
}

function stillFrame<K extends ComponentId>(id: K, scene: TimedScene, fps: number) {
  const part: PartManifest<K> = PARTS[id];
  const props = COMPONENT_PROPS[id].parse(scene.props) as ComponentProps[K];
  const durationMs = scene.endMs - scene.startMs;
  return Math.max(
    0,
    Math.round((part.busiestAt(props, durationMs, scene.actions ?? []) * fps) / 1000),
  );
}

/** Render silent chapters serially and report the time and frames spent on fresh video jobs. */
export async function renderFilm({
  inputs,
  output,
  stillsDir,
  cacheDir,
  timeoutMs = 180_000,
  renderer,
  progress,
}: FilmRender) {
  if (
    !inputs.length ||
    inputs.some((input) => input.aspect !== inputs[0]!.aspect || input.fps !== inputs[0]!.fps)
  )
    throw new Error("Supply chapters with one aspect and frame rate");
  await mkdir(stillsDir, { recursive: true });
  const fingerprint = await pictureHash();
  return temporary(async (dir) => {
    const session = renderer ?? remotionRenderer();
    let frames = 0;
    let videoMs = 0;
    const measured: Renderer = {
      kill: () => session.kill(),
      async run(job) {
        const start = performance.now();
        if (job.kind === "still") {
          const scene = job.input.scenes[job.index]!;
          await session.run({ ...job, frame: stillFrame(scene.component, scene, job.input.fps) });
        } else {
          await session.run(job);
        }
        if (job.kind === "video") {
          videoMs += performance.now() - start;
          frames += sceneFrames(job.input.scenes[job.index]!, job.input.fps).durationInFrames;
        }
      },
    };
    try {
      await timed(session, { kind: "bundle", directory: join(dir, "bundle") }, timeoutMs);
      const chapters: string[] = [];
      let number = 0;
      for (const input of inputs) {
        const clips: string[] = [];
        for (const [index, scene] of input.scenes.entries()) {
          progress?.(`${input.chapterId ?? "Film"} ${scene.id} ${scene.component}`);
          // The incoming clip also draws the preceding scene during a transition.
          const transitionContext = JSON.stringify([
            fingerprint,
            scene.transition === "cut" ? undefined : input.scenes[index - 1],
            input.scenes[index + 1]?.transition,
          ]);
          const { video, still } = await checkpoint(
            measured,
            input,
            index,
            resolve(cacheDir),
            timeoutMs,
            transitionContext,
          );
          clips.push(video);
          await copyFile(
            still,
            join(stillsDir, "scene-" + String(++number).padStart(2, "0") + ".png"),
          );
        }
        const chapter =
          inputs.length === 1 ? output : join(dir, "chapter-" + chapters.length + ".mp4");
        if (clips.length === 1) await copyFile(clips[0]!, chapter);
        else await concatVideos(clips, chapter);
        chapters.push(chapter);
      }
      await timed(session, { kind: "close" }, timeoutMs);
      if (chapters.length > 1) await concatVideos(chapters, output);
      return { frames, videoMs };
    } catch (error) {
      if (!(error instanceof RenderTimeout)) session.kill();
      throw error;
    }
  });
}
