import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { TARGET_LUFS } from "@studio/core";
import { temporary } from "../ffmpeg/run";
import { ffmpegOver } from "../footage/process";
import type { Shot } from "./director";
import type { Rect } from "./seats";

const FPS = 30;

/** A file name inside a filter, escaped once for the option and once for the graph around it. */
const inFilter = (file: string) => file.replace(/[\\':]/g, "\\$&").replace(/[\\'[\],;]/g, "\\$&");

/** Cut between the wide picture and one crop per seat in a single pass, on exact frames. */
export async function renderPodcast(
  file: string,
  shots: readonly Shot[],
  crops: readonly Rect[],
  output: string,
) {
  const durationMs = shots.at(-1)!.endMs;
  await temporary(async (dir) => {
    const input = (shot: Shot) => (shot.view === "wide" ? 0 : shot.view + 1);
    // Half a frame early, so rounding can never land the change one frame late.
    const seconds = (ms: number) => ((Math.round((ms * FPS) / 1000) - 0.5) / FPS).toFixed(4);
    const cues = join(dir, "cues.txt");
    await writeFile(
      cues,
      shots
        .slice(1)
        .map((shot) => `${seconds(shot.startMs)} streamselect@cut map ${input(shot)};\n`)
        .join(""),
    );
    const names = ["wide", ...crops.map((_, i) => `seat${i}`)];
    const label = (suffix: string) => names.map((n) => `[${n}${suffix}]`).join("");
    const finish = "scale=1920:1080:flags=lanczos,setsar=1";
    const cue = shots.length > 1 ? `sendcmd=f=${inFilter(cues)},` : "";
    const graph = [
      `[0:v:0]fps=${FPS},${cue}split=${names.length}${label("")}`,
      `[wide]scale=1920:1080:force_original_aspect_ratio=decrease:flags=lanczos,pad=1920:1080:-1:-1,setsar=1[wide1]`,
      ...crops.map(
        (c, i) => `[seat${i}]crop=${c.width}:${c.height}:${c.x}:${c.y},${finish}[seat${i}1]`,
      ),
      `${label("1")}streamselect@cut=inputs=${names.length}:map=${input(shots[0]!)}[v]`,
    ].join(";");
    // Only a finished film takes the output's name, so a failed run leaves nothing to clear away.
    const partial = join(dirname(resolve(output)), `.${randomUUID()}.mp4`);
    try {
      await ffmpegOver(durationMs, [
        ...["-i", resolve(file), "-filter_complex", graph, "-map", "[v]", "-map", "0:a:0"],
        ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p"],
        ...["-af", `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11`, "-c:a", "aac", "-b:a", "192k"],
        ...["-ar", "48000", "-t", (durationMs / 1000).toFixed(3), "-movflags", "+faststart"],
        partial,
      ]);
      await rename(partial, resolve(output));
    } finally {
      await rm(partial, { force: true });
    }
  });
}
