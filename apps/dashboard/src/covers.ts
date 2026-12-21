import { execFile } from "node:child_process";

const widths = new Map([
  ["hero", 264],
  ["row", 54],
  ["strip", 128],
  ["detail", 540],
]);
const cache = new Map<string, Promise<Buffer>>();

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
        `scale=${width}:-2:flags=lanczos`,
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
    child.stdin!.on("error", reject).end(source);
  });
}

/** Cache only the four display sizes, coalescing simultaneous reads of immutable artifacts. */
export function cover(key: string, size: string | null, load: () => Promise<Uint8Array>) {
  const width = widths.get(size ?? "") ?? 540;
  const id = width + ":" + key;
  let result = cache.get(id);
  if (!result) {
    result = load()
      .then((source) => resize(source, width))
      .catch((error: unknown) => {
        cache.delete(id);
        throw error;
      });
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    cache.set(id, result);
  }
  return result;
}
