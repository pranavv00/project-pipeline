import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const execute = promisify(execFile);

/** Run a bounded media process without shell interpolation. */
export async function run(program: "ffmpeg" | "ffprobe" | "say", args: string[]) {
  try {
    return await execute(program, args, {
      timeout: 300_000,
      killSignal: "SIGKILL",
      maxBuffer: 4 * 1024 * 1024,
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      if (program === "say")
        throw new Error("SayVoice requires macOS and its say command", { cause: error });
      throw new Error(
        "FFmpeg and ffprobe are required. Install with brew install ffmpeg or sudo apt install ffmpeg.",
        { cause: error },
      );
    }
    throw error;
  }
}

/** Run FFmpeg with progress disabled so long clips cannot fill stderr. */
export function ffmpeg(args: string[]) {
  return run("ffmpeg", ["-hide_banner", "-nostdin", "-nostats", "-y", ...args]);
}

/** Remove intermediate files on both success and failure. */
export async function temporary<T>(work: (directory: string) => Promise<T>) {
  const dir = await mkdtemp(join(tmpdir(), "studio-media-"));
  try {
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
