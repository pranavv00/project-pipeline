import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile, mkdir, rename, rm, stat, utimes } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { RenderInput } from "@studio/core";
import { browserIdentity } from "../browser";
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

/**
 * Fingerprint everything a frame depends on besides its input, once per render: scene code, the
 * timing rules in core, public assets with the bundled fonts, installed packages and the browser.
 */
// https://nodejs.org/api/fs.html#fspromisesreaddirpath-options
export async function pictureHash(root = fileURLToPath(new URL("../../", import.meta.url))) {
  const hash = createHash("sha256").update(browserIdentity());
  async function add(path: string) {
    const bytes = await readFile(path);
    hash.update(JSON.stringify([path.slice(root.length), bytes.length])).update(bytes);
  }
  const { dependencies } = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as {
    dependencies: Record<string, string>;
  };
  // The installed manifests, since a range in our own does not say which version draws.
  for (const name of Object.keys(dependencies).sort())
    await add(join(root, "node_modules", name, "package.json"));
  await add(join(root, "remotion-renderer.patch"));
  for (const folder of ["src", "public", "node_modules/@studio/core/src"]) {
    const dir = join(root, folder);
    const files = await readdir(dir, { recursive: true, withFileTypes: true });
    const paths = files
      .filter((file) => file.isFile() && !file.name.endsWith(".test.ts"))
      .map((file) => join(file.parentPath, file.name))
      .sort();
    for (const path of paths) await add(path);
  }
  return hash.digest("hex");
}

/** The cache prefix that keeps one video's scenes apart from every other's. */
export const sceneOwner = (videoId: string) => createHash("sha256").update(videoId).digest("hex");

/** Delete a finished video's cached scenes, in every shape. Other videos' scenes are left alone. */
export async function retireScenes(videoId: string, cacheDir = ".studio/scenes") {
  const names = await readdir(cacheDir).catch(() => []);
  const owner = sceneOwner(videoId) + "-";
  for (const name of names)
    if (name.startsWith(owner)) await rm(join(cacheDir, name), { force: true });
}

const UNUSED_SCENE_MS = 7 * 24 * 60 * 60 * 1000;
// A scene with or without its owner, or the partial output of a killed process.
const CACHED =
  /^(?:(?:[a-f0-9]{64}-)?[a-f0-9]{64}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.(?:mp4|png)$/;

/** Delete scenes no render has used for a week, for videos that were never retired. */
export async function sweepScenes(cacheDir: string) {
  for (const name of await readdir(cacheDir).catch(() => [])) {
    if (!CACHED.test(name)) continue;
    const path = join(cacheDir, name);
    // Another process may retire it first.
    const file = await stat(path).catch(() => undefined);
    if (file && Date.now() - file.mtimeMs > UNUSED_SCENE_MS) await rm(path, { force: true });
  }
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
  // leaves differently when the next one cuts in. A montage shows frames of any scene.
  // Other scenes' graphics need no rerender.
  // https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options
  const previous = scene.transition === "cut" ? null : (input.scenes[index - 1] ?? null);
  const quotes = [scene, previous].some((drawn) => drawn?.component === "flash_montage");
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
        previous,
        input.scenes[index + 1]?.transition ?? null,
        quotes ? input.scenes : null,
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
    ) {
      // Say it is in use, so a sweep by another render leaves it.
      const now = new Date();
      await utimes(target, now, now);
      return target;
    }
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
