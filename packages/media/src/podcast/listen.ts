import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { temporary } from "../ffmpeg/run";
import { ffmpegOver, processLimitMs } from "../footage/process";
import type { Turn } from "./director";
import type { PodcastModels } from "./models";

type Segment = { start: number; end: number; speaker: number };

/** Who speaks when. Voices are numbered from 0 in no special order. */
export async function whoSpeaksWhen(
  file: string,
  durationMs: number,
  people: number,
  models: PodcastModels,
): Promise<Turn[]> {
  return temporary(async (dir) => {
    const pcm = join(dir, "voice.f32");
    const answer = join(dir, "turns.json");
    await ffmpegOver(durationMs, [
      ...["-i", resolve(file), "-map", "0:a:0", "-ac", "1", "-ar", "16000"],
      ...["-f", "f32le", pcm],
    ]);
    const worker = fileURLToPath(new URL("./listen.worker.ts", import.meta.url));
    await promisify(execFile)(
      process.execPath,
      ["--import", "tsx", worker, pcm, answer, models.segments, models.voices, String(people)],
      { timeout: processLimitMs(durationMs), killSignal: "SIGKILL", maxBuffer: 1 << 24 },
    );
    return (JSON.parse(await readFile(answer, "utf8")) as Segment[])
      .map(({ start, end, speaker }) => ({
        speaker,
        startMs: Math.round(start * 1000),
        endMs: Math.min(durationMs, Math.round(end * 1000)),
      }))
      .filter((turn) => turn.endMs > turn.startMs)
      .sort((a, b) => a.startMs - b.startMs);
  });
}
