import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile, mkdir, rename, rm, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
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

/** Fingerprint scene code and public assets once per render, including bundled fonts. */
// https://nodejs.org/api/fs.html#fspromisesreaddirpath-options
export async function pictureHash(root = fileURLToPath(new URL("../../", import.meta.url))) {
  const hash = createHash("sha256");
  for (const folder of ["src", "public"]) {
    const dir = join(root, folder);
    const files = await readdir(dir, { recursive: true, withFileTypes: true });
    const paths = files
      .filter((file) => file.isFile() && !file.name.endsWith(".test.ts"))
      .map((file) => join(file.parentPath, file.name))
      .sort();
    for (const path of paths) {
      const bytes = await readFile(path);
      hash.update(JSON.stringify([path.slice(root.length), bytes.length])).update(bytes);
    }
  }
  return hash.digest("hex");
}

/** Publish only completed files, so even a crash between picture and still is recoverable. */
export async function checkpoint(
  renderer: Renderer,
  input: RenderInput,
  index: number,
  dir: string,
  timeoutMs: number,
  fingerprint?: string,
  owner?: string,
) {
  const scene = input.scenes[index]!;
  // The caption layer can read across a rounded frame boundary. Include all
  // lines and timings. A scene also draws the one before it while they blend, and
  // leaves differently when the next one cuts in. Other scenes' graphics need no rerender.
  // https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        fingerprint ?? (await pictureHash()),
        {
          ...input,
          scenes: input.scenes.map(({ startMs, endMs, component }) => ({
            startMs,
            endMs,
            component: component === "kinetic_captions",
          })),
        },
        scene,
        scene.transition === "cut" ? null : (input.scenes[index - 1] ?? null),
        input.scenes[index + 1]?.transition ?? null,
      ]),
    )
    .digest("hex");
  await mkdir(dir, { recursive: true });
  async function ensure(kind: "video" | "still", ext: string) {
    const target = join(dir, owner ? owner + "-" + key + ext : key + ext);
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
