import { execFile } from "node:child_process";

const widths = new Map([
  // Twice the size each is drawn at, so covers stay sharp on a high-density screen.
  ["hero", 600],
  ["row", 192],
  ["strip", 384],
  ["detail", 800],
]);
const cache = new Map<string, Promise<Uint8Array>>();

// https://ffmpeg.org/ffmpeg-filters.html#scale
function resize(source: Uint8Array, width: number) {
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "image2pipe",
        "-i",
        "pipe:0",
        "-frames:v",
        "1",
        "-vf",
        `scale='min(iw,${width})':-2:flags=lanczos`,
        "-q:v",
        "4",
        "-f",
        "mjpeg",
        "pipe:1",
      ],
      { encoding: "buffer", timeout: 10000 },
      (error, data) => {
        if (error || !data.length) reject(error ?? new Error("Empty cover"));
        else resolve(data);
      },
    );
    // The completion callback owns the slot until FFmpeg exits, even on a broken pipe.
    child.stdin?.on("error", () => {}).end(source);
  });
}

let available = 2;
const waiting: (() => void)[] = [];
let warned = false;

async function resizedCover(load: () => Promise<Uint8Array>, width: number, id: string) {
  if (available) available--;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    const source = await load();
    try {
      return await resize(source, width);
    } catch {
      if (!warned) {
        warned = true;
        console.warn("Cover resize failed. Serving stored images.");
      }
      cache.delete(id);
      return source;
    }
  } finally {
    const next = waiting.shift();
    if (next) next();
    else available++;
  }
}

/** Cache only the four display sizes, coalescing simultaneous reads of immutable artifacts. */
export function cover(key: string, size: string | null, load: () => Promise<Uint8Array>) {
  const width = widths.get(size ?? "") ?? 800;
  const id = width + ":" + key;
  let result = cache.get(id);
  if (!result) {
    result = resizedCover(load, width, id).catch((error: unknown) => {
      cache.delete(id);
      throw error;
    });
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    cache.set(id, result);
  }
  return result;
}
