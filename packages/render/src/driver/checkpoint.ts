import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { RenderInput } from "@studio/core";
import type { Job, Renderer } from "./renderer";

export class RenderTimeout extends Error {}

/** Give each operation a hard wall-time limit, including browser startup and teardown. */
export async function timed(renderer: Renderer, job: Job, timeoutMs: number) {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      renderer.run(job),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new RenderTimeout(`Remotion ${job.kind} timed out after ${timeoutMs} ms`));
          renderer.kill();
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Publish only completed files, so even a crash between picture and still is recoverable. */
export async function checkpoint(
  renderer: Renderer,
  input: RenderInput,
  index: number,
  dir: string,
  timeoutMs: number,
) {
  const scene = input.scenes[index]!;
  // The caption layer can read across a rounded frame boundary. Include all
  // lines and timings, but edits to another scene's graphics need no rerender.
  // https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        "video-v1",
        {
          ...input,
          scenes: input.scenes.map(({ startMs, endMs, component }) => ({
            startMs,
            endMs,
            component: component === "kinetic_captions",
          })),
        },
        scene,
      ]),
    )
    .digest("hex");
  await mkdir(dir, { recursive: true });
  async function ensure(kind: "video" | "still", ext: string) {
    const target = join(dir, key + ext);
    if (
      (
        await stat(target).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
          return undefined;
        })
      )?.size
    )
      return target;
    const output = join(dir, randomUUID() + ext);
    try {
      await timed(renderer, { kind, input, index, output }, timeoutMs);
      if (!(await stat(output)).size) throw new Error("Empty render for " + scene.id);
      // Same filesystem for atomic rename. https://nodejs.org/api/fs.html#fspromisesrenameoldpath-newpath
      await rename(output, target);
      return target;
    } finally {
      await rm(output, { force: true });
    }
  }
  return {
    video: await ensure("video", ".mp4"),
    still: await ensure("still", ".png"),
    sceneId: scene.id,
  };
}
