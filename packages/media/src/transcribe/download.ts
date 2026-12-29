import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm, stat, statfs } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { MODEL_BYTES, MODEL_SHA256, MODEL_URL } from "./model";

export { MODEL_BYTES, MODEL_NAME, MODEL_URL } from "./model";

/** Room to leave free after the download, for the edits it is for. */
const SPARE = 1024 ** 3;

/** A refusal or a stop the person at the screen can act on. */
export class ModelDownloadError extends Error {
  override name = "ModelDownloadError";
}

export interface ModelDownload {
  /** Stops it. What has arrived stays for the next try. */
  signal: AbortSignal;
  /** Called with the bytes on disk as they arrive. */
  onBytes?: (bytes: number) => void;
  /** Called when every byte is here and the file is being checked. */
  onCheck?: () => void;
  url?: string;
  bytes?: number;
  sha256?: string;
  /** Free bytes on the disk that holds a folder. */
  free?: (folder: string) => Promise<number>;
  /** How long the server may send nothing. */
  silentMs?: number;
}

const partOf = (target: string) => target + ".part";
const sizeOf = async (file: string) => (await stat(file).catch(() => null))?.size ?? 0;
const freeOn = async (folder: string) => {
  const disk = await statfs(folder);
  return disk.bavail * disk.bsize;
};

/** The bytes an earlier download left for the next one to carry on from. */
export const modelBytesHeld = (target: string) => sizeOf(partOf(target));

/**
 * Bring the pinned speech model to `target`. The bytes gather in a file beside it, so a later try
 * carries on where this one stopped, and it takes its name only once its digest matches. The
 * request names the file and the bytes wanted, and nothing about this computer or its owner.
 */
export async function downloadModel(target: string, options: ModelDownload): Promise<void> {
  const {
    signal,
    onBytes = () => {},
    onCheck = () => {},
    url = MODEL_URL,
    bytes = MODEL_BYTES,
    sha256 = MODEL_SHA256,
    free = freeOn,
    silentMs = 60_000,
  } = options;
  const part = partOf(target);
  await mkdir(dirname(target), { recursive: true });
  let held = await sizeOf(part);
  if (held > bytes) {
    await rm(part);
    held = 0;
  }
  if ((await free(dirname(target))) < bytes - held + SPARE)
    throw new ModelDownloadError(
      `This disk needs ${((bytes - held + SPARE) / 1e9).toFixed(1)} GB free for the speech model and some room to work. Free some space and try again.`,
    );
  onBytes(held);
  if (held < bytes) held = await receive();
  if (held !== bytes) {
    if (held > bytes) await rm(part, { force: true });
    throw new ModelDownloadError("The download stopped early. Carry on to get the rest.");
  }

  onCheck();
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(part, { signal })) hash.update(chunk as Buffer);
  if (hash.digest("hex") !== sha256) {
    await rm(part, { force: true });
    throw new ModelDownloadError(
      "The file that arrived is not the speech model Studio knows, so it was deleted. Try again.",
    );
  }
  signal.throwIfAborted();
  await rename(part, target);

  /** Add what is missing to the part file. Returns the bytes it then holds. */
  async function receive() {
    const silence = new AbortController();
    const patience = setTimeout(() => silence.abort(), silentMs);
    try {
      // https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Range_requests
      const answer = await fetch(url, {
        signal: AbortSignal.any([signal, silence.signal]),
        headers: {
          "User-Agent": "studio",
          // With a range, fetch asks for unpacked bytes by itself.
          ...(held ? { Range: `bytes=${held}-` } : { "Accept-Encoding": "identity" }),
        },
      });
      if (!answer.ok || !answer.body) {
        await answer.body?.cancel();
        throw new ModelDownloadError(
          `The site that holds the speech model answered with an error (${answer.status}). Try again later.`,
        );
      }
      // A server that ignores the range, or answers another one, sends bytes from another place.
      const carriesOn =
        answer.status === 206 &&
        !!answer.headers.get("content-range")?.startsWith(`bytes ${held}-`);
      if (answer.status === 206 && !carriesOn) {
        await answer.body.cancel();
        await rm(part, { force: true });
        throw new ModelDownloadError("The download could not carry on. Try again to start over.");
      }
      let have = carriesOn ? held : 0;
      const file = await open(part, carriesOn ? "a" : "w", 0o600);
      try {
        for await (const chunk of answer.body as AsyncIterable<Uint8Array>) {
          patience.refresh();
          await file.appendFile(chunk);
          have += chunk.length;
          onBytes(have);
          if (have > bytes) break;
        }
        await file.sync();
      } finally {
        await file.close();
      }
      return have;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof ModelDownloadError) throw error;
      if ((error as NodeJS.ErrnoException).code === "ENOSPC")
        throw new ModelDownloadError("The disk is full. Free some space, then carry on.");
      throw new ModelDownloadError(
        "The connection was lost. What has arrived is kept. Carry on when you are online.",
        { cause: error },
      );
    } finally {
      clearTimeout(patience);
    }
  }
}
