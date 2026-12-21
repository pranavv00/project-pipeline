import { fork } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { EditPlan, NORMALISED_FORMAT, RENDER_SIZES, type AspectRatio } from "@studio/core";
import { concatVideos } from "@studio/media";
import { temporary } from "@studio/media/ffmpeg";
import {
  beatFrameRange,
  beatScenes,
  IMPLEMENTED_REEL_LOOKS,
  reelDurationInFrames,
  type BeatScene,
} from "../reel/composition";
import type { ReelJob } from "../reel/worker";
import { pictureHash, RenderTimeout } from "./checkpoint";

/** Supervised Remotion worker interface for reel rendering (injectable for tests). */
export interface ReelRenderer {
  run(job: ReelJob): Promise<void>;
  kill(): void;
}

/** Spawns a supervised child process running `src/reel/worker.ts`. */
export function remotionReelRenderer(): ReelRenderer {
  const worker = fork(new URL("../reel/worker.ts", import.meta.url), [], {
    execArgv: ["--import", "tsx"],
    detached: true,
  });
  let pending: { resolve: () => void; reject: (error: Error) => void } | undefined;
  let exited = false;
  const children = new Set<number>();
  function stopGroup(pid: number) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      /* already exited or part of the worker group */
    }
  }
  worker.on("message", (msg: string | null | number) => {
    if (typeof msg === "number") {
      if (msg > 0) children.add(msg);
      else children.delete(-msg);
      return;
    }
    if (msg) pending?.reject(new Error(msg));
    else pending?.resolve();
    pending = undefined;
  });
  worker.on("error", (error) => pending?.reject(error));
  worker.on("exit", (code, signal) => {
    exited = true;
    children.forEach(stopGroup);
    pending?.reject(new Error("Reel render worker exited " + (signal ?? code)));
  });
  return {
    run(job) {
      return new Promise<void>((resolveJob, rejectJob) => {
        if (exited || pending) return rejectJob(new Error("Reel render worker unavailable"));
        pending = { resolve: resolveJob, reject: rejectJob };
        worker.send(job);
      });
    },
    kill() {
      if (exited || !worker.pid) return;
      children.forEach(stopGroup);
      stopGroup(worker.pid);
      worker.kill("SIGKILL");
    },
  };
}

/** Runs one worker job under a hard wall-time deadline, killing the browser process group on timeout. */
async function timedReelJob(renderer: ReelRenderer, job: ReelJob, timeoutMs: number) {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      renderer.run(job),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new RenderTimeout(`Remotion reel ${job.kind} timed out after ${timeoutMs} ms`));
          renderer.kill();
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function sha256File(file: string): Promise<string> {
  return createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
}

export interface RenderReelRequest {
  plan: EditPlan;
  cutFile: string;
  aspect: AspectRatio;
  outDir: string;
  cacheDir?: string;
  timeoutMs?: number;
  progress?: (line: string) => Promise<void>;
}

export interface RenderReelResult {
  file: string;
  aspect: AspectRatio;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  frames: number;
  /** One entry per beat (`sceneId` = beat id), so frame checks and reviewers can sample one frame per sentence. */
  scenes: BeatScene[];
}

/**
 * Renders one beat chunk to an atomic checkpoint file so a crashed reel render
 * resumes without redoing finished beats.
 */
export async function checkpointReelBeat(
  renderer: ReelRenderer,
  options: {
    plan: EditPlan;
    aspect: AspectRatio;
    cutSrc: string;
    cutSha256: string;
    scene: BeatScene;
    frameRange: [number, number];
    cacheDir: string;
    timeoutMs: number;
    fingerprint: string;
    owner: string;
  },
): Promise<string> {
  const {
    plan,
    aspect,
    cutSrc,
    cutSha256,
    scene,
    frameRange,
    cacheDir,
    timeoutMs,
    fingerprint,
    owner,
  } = options;
  const key = createHash("sha256")
    .update(JSON.stringify([fingerprint, cutSha256, aspect, plan, scene.sceneId, frameRange]))
    .digest("hex");
  await mkdir(cacheDir, { recursive: true });
  const target = join(cacheDir, `${owner}-${key}.mp4`);
  if (
    (
      await stat(target).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== "ENOENT") throw err;
        return undefined;
      })
    )?.size
  ) {
    return target;
  }
  const output = join(cacheDir, `${randomUUID()}.mp4`);
  try {
    await timedReelJob(
      renderer,
      { kind: "beat", plan, aspect, cutSrc, frameRange, output },
      timeoutMs,
    );
    if (!(await stat(output)).size) throw new Error(`Empty render for beat ${scene.sceneId}`);
    // Atomic publish on the same filesystem so a crash never leaves a partial checkpoint.
    await rename(output, target);
    return target;
  } finally {
    await rm(output, { force: true });
  }
}

/**
 * Renders the visual reel (muted; audio mixing happens afterwards) for an
 * `EditPlan` and its local cut file, checkpointed per beat under the driver's
 * time limit. Fetches nothing from the network: fonts and scripts are bundled,
 * and `cutFile` is staged into the bundle's `public/` directory.
 */
export async function renderReel(
  request: RenderReelRequest,
  renderer?: ReelRenderer,
): Promise<RenderReelResult> {
  const plan = EditPlan.parse(request.plan);
  if (!(IMPLEMENTED_REEL_LOOKS as readonly string[]).includes(plan.look.id)) {
    throw new Error(
      `reel look "${plan.look.id}" is not implemented yet; available: ${IMPLEMENTED_REEL_LOOKS.join(", ")}`,
    );
  }
  if (!plan.aspects.includes(request.aspect)) {
    throw new Error(`edit plan has no layout for aspect ${request.aspect}`);
  }
  const fps = NORMALISED_FORMAT.fps;
  const { width, height } = RENDER_SIZES[request.aspect];
  const frames = reelDurationInFrames(plan, fps);
  const scenes = beatScenes(plan);
  const timeoutMs = request.timeoutMs ?? 180_000;
  const outDir = resolve(request.outDir);
  const cacheDir = resolve(request.cacheDir ?? join(outDir, ".chunks"));
  const cutFile = resolve(request.cutFile);
  const cutSha256 = await sha256File(cutFile);
  const cutSrc = `reel/${cutSha256}.mp4`;
  const owner = createHash("sha256")
    .update(`${outDir}:${plan.look.id}:${request.aspect}`)
    .digest("hex")
    .slice(0, 16);
  const fingerprint = await pictureHash();

  await mkdir(outDir, { recursive: true });
  const finalFile = join(outDir, "reel.mp4");

  return temporary(async (dir) => {
    const session = renderer ?? remotionReelRenderer();
    try {
      await timedReelJob(
        session,
        { kind: "bundle", directory: join(dir, "bundle"), cutFile, cutAsset: cutSrc },
        timeoutMs,
      );
      const chunks: string[] = [];
      for (const [i, scene] of scenes.entries()) {
        await request.progress?.(
          `Rendering ${plan.look.id} beat ${scene.sceneId} (${i + 1}/${scenes.length})`,
        );
        const frameRange = beatFrameRange(scene, fps, frames);
        if (frameRange[1] < frameRange[0]) continue;
        const chunk = await checkpointReelBeat(session, {
          plan,
          aspect: request.aspect,
          cutSrc,
          cutSha256,
          scene,
          frameRange,
          cacheDir,
          timeoutMs,
          fingerprint,
          owner,
        });
        chunks.push(chunk);
      }
      await timedReelJob(session, { kind: "close" }, timeoutMs);
      const tempOut = join(outDir, `${randomUUID()}.mp4`);
      try {
        await concatVideos(chunks, tempOut);
        await rename(tempOut, finalFile);
      } finally {
        await rm(tempOut, { force: true });
      }
      // Retire only our completed checkpoints.
      const retired = new RegExp(`^${owner}-[a-f0-9]{64}\\.mp4$`);
      for (const name of await readdir(cacheDir).catch(() => [] as string[])) {
        if (retired.test(name)) await rm(join(cacheDir, name), { force: true });
      }
      return {
        file: finalFile,
        aspect: request.aspect,
        width,
        height,
        fps,
        durationMs: plan.cut.cutDurationMs,
        frames,
        scenes,
      };
    } catch (error) {
      if (!(error instanceof RenderTimeout)) session.kill();
      throw error;
    }
  });
}
