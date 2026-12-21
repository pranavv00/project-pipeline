import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);

/** How long an FFmpeg run over a clip may take: two minutes plus four times the clip. */
export function processLimitMs(clipMs: number): number {
  const ms = Number.isFinite(clipMs) ? Math.max(0, Math.round(clipMs)) : 0;
  return 120_000 + 4 * ms;
}

/** Run FFmpeg over a whole clip with a time limit that grows with the clip's length. */
export async function ffmpegOver(clipMs: number, args: string[]) {
  try {
    return await execute("ffmpeg", ["-hide_banner", "-nostdin", "-nostats", "-y", ...args], {
      timeout: processLimitMs(clipMs),
      killSignal: "SIGKILL",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new Error(
        "FFmpeg and ffprobe are required. Install with brew install ffmpeg or sudo apt install ffmpeg.",
        { cause: error },
      );
    throw error;
  }
}
