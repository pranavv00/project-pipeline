import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import {
  applyLookPack,
  COMPONENT_PROPS,
  PARTS,
  RenderInput,
  RENDER_FPS,
  RENDER_SIZES,
  RenderedVideo,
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
import { scorePlanForFilm } from "@studio/core/score";
import { concatVideos, mixFilmAudio, muxAudio, preflight, ScoreEngine } from "@studio/media";
import type { ObjectStore } from "@studio/storage";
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
  /** Keeps this film's cached scenes apart, so they can be retired together. */
  owner?: string;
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

/** Every scene that failed to draw, so the caller can replace those alone. */
export class SceneRenderError extends Error {
  constructor(
    readonly sceneId: string,
    options: ErrorOptions,
  ) {
    super(`Scene ${sceneId} failed to render`, options);
    this.name = "SceneRenderError";
  }
}

// Each browser wants about four cores and a gigabyte. Past three, a laptop only swaps.
const sessionsFor = (chapters: number) =>
  Math.max(1, Math.min(chapters, 3, Math.floor(availableParallelism() / 4)));

/**
 * Render silent chapters, several at a time with a browser each, and report the time and frames
 * spent on fresh video jobs. Finished scenes stay in the cache until `retireScenes`.
 */
export async function renderFilm({
  inputs,
  output,
  stillsDir,
  cacheDir,
  owner,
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
    let frames = 0;
    let videoMs = 0;
    const stills: { sceneId: string; path: string }[][] = inputs.map(() => []);
    const chapters: string[] = [];
    const firstNumber = inputs.map((_, i) =>
      inputs.slice(0, i).reduce((sum, input) => sum + input.scenes.length, 1),
    );
    const queue = [...inputs.keys()];
    const sessions = new Set<Renderer>();

    async function work(session: Renderer, worker: number) {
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
      await timed(session, { kind: "bundle", directory: join(dir, "bundle-" + worker) }, timeoutMs);
      for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
        const input = inputs[at]!;
        const clips: string[] = [];
        for (const [index, scene] of input.scenes.entries()) {
          progress?.(`${input.chapterId ?? "Film"} ${scene.id} ${scene.component}`);
          const drawn = await checkpoint(
            measured,
            input,
            index,
            resolve(cacheDir),
            timeoutMs,
            fingerprint,
            owner,
          ).catch((cause: unknown) => {
            throw new SceneRenderError(scene.id, { cause });
          });
          clips.push(drawn.video);
          const number = String(firstNumber[at]! + index).padStart(2, "0");
          const path = join(stillsDir, "scene-" + number + ".png");
          await copyFile(drawn.still, path);
          stills[at]!.push({ sceneId: scene.id, path });
        }
        const chapter = inputs.length === 1 ? output : join(dir, "chapter-" + at + ".mp4");
        if (clips.length === 1) await copyFile(clips[0]!, chapter);
        else await concatVideos(clips, chapter);
        chapters[at] = chapter;
      }
      await timed(session, { kind: "close" }, timeoutMs);
    }

    const count = renderer ? 1 : sessionsFor(inputs.length);
    for (let i = 0; i < count; i++) sessions.add(renderer ?? remotionRenderer());
    const outcomes = await Promise.allSettled(
      [...sessions].map((session, i) =>
        work(session, i).catch((error: unknown) => {
          // Let the other chapters finish and be cached. Take no new ones.
          queue.length = 0;
          const cause = error instanceof SceneRenderError ? error.cause : error;
          if (!(cause instanceof RenderTimeout)) session.kill();
          throw error;
        }),
      ),
    );
    const failed = outcomes.find((o) => o.status === "rejected");
    if (failed) throw failed.reason;
    if (chapters.length > 1) await concatVideos(chapters, output);
    return { frames, videoMs, stills: stills.flat() };
  });
}

/** The cache prefix that keeps one video's scenes apart from every other's. */
const sceneOwner = (videoId: string) => createHash("sha256").update(videoId).digest("hex");

/** Delete a finished film's cached scenes. Other videos' scenes are left alone. */
export async function retireScenes(videoId: string, cacheDir = ".studio/scenes") {
  const names = await readdir(cacheDir).catch(() => []);
  const owner = sceneOwner(videoId) + "-";
  for (const name of names)
    if (name.startsWith(owner)) await rm(join(cacheDir, name), { force: true });
}

export interface FilmRequest {
  videoId: string;
  film: FilmPlan;
  voice: VoiceTrack;
  brand: DesignTokens;
  language: Script["language"];
  aspect: AspectRatio;
  prefix: string;
  store: ObjectStore;
  cacheDir?: string;
  progress?: (line: string) => void;
}

/** Render a film, score it by chapter, voice its cues, and store the finished file with its stills. */
export async function renderFilmProduction(request: FilmRequest) {
  const { film, voice, aspect, store, prefix } = request;
  const inputs = chapterInputs(film, voice, request.brand, request.language, aspect);
  return temporary(async (dir) => {
    const at = (name: string) => join(dir, name);
    const { stills } = await renderFilm({
      inputs,
      output: at("picture.mp4"),
      stillsDir: at("stills"),
      cacheDir: request.cacheDir ?? ".studio/scenes",
      owner: sceneOwner(request.videoId),
      progress: request.progress,
    });
    request.progress?.("Scoring and mixing");
    await store.getToFile(voice.audioKey, at("voice.wav"));
    await new ScoreEngine().generate(scorePlanForFilm(film, voice.durationMs), at("music.wav"));
    const mix = await mixFilmAudio(film, {
      voice: at("voice.wav"),
      words: voice.lines.flatMap((line) => line.words),
      music: at("music.wav"),
      durationMs: voice.durationMs,
      output: at("mix.wav"),
    });
    await muxAudio(at("picture.mp4"), at("mix.wav"), at("film.mp4"));
    const check = await preflight(at("film.mp4"), "youtube_long");
    if (!check.ok) throw new Error(`Preflight ${aspect}: ${check.errors.join(", ")}`);
    const size = RENDER_SIZES[aspect];
    if (
      check.info.width !== size.width ||
      check.info.height !== size.height ||
      Math.abs(check.info.durationMs - voice.durationMs) > 150
    )
      throw new Error("Unexpected dimensions or duration for " + aspect);
    const root = prefix + "/" + aspect.replace(":", "x");
    const storageKey = root + "/video.mp4";
    const video = RenderedVideo.parse({
      ...check.info,
      storageKey,
      aspect,
      loudnessLufs: mix.lufs,
      scenes: film.chapters.flatMap((c) =>
        c.scenes.map(({ id, startMs, endMs }) => ({ sceneId: id, startMs, endMs })),
      ),
    });
    const saved = [];
    for (const { sceneId, path } of stills) {
      const key = root + "/" + sceneId + ".png";
      await store.putFile(key, path, { contentType: "image/png" });
      saved.push({ sceneId, storageKey: key });
    }
    await store.putFile(storageKey, at("film.mp4"), { contentType: "video/mp4" });
    return { video, stills: saved };
  });
}
