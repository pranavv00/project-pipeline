import { CutList, FRAME_TOLERANCE_MS } from "@studio/core";
import { resolve } from "node:path";
import { probe } from "../ffmpeg";
import { run } from "../ffmpeg/run";
import { digest, writeMovie } from "./intake";
import { ffmpegOver } from "./process";

const frame = (ms: number) => Math.round((ms * 30) / 1000);

/** Select on the source grid, rounding cumulative cut positions to avoid accumulating drift. */
export function videoFilter(list: CutList) {
  const ranges = list.kept.map(({ sourceStartMs, cutStartMs }, i) => {
    const first = frame(cutStartMs);
    const count = frame(list.kept[i + 1]?.cutStartMs ?? list.cutDurationMs) - first;
    if (!count) throw new Error("A kept range is shorter than one frame");
    const start = first + frame(sourceStartMs - cutStartMs);
    return "between(n," + start + "," + (start + count - 1) + ")";
  });
  // A flat sum hits FFmpeg's expression depth limit around 100 terms.
  function sum(parts: string[]): string {
    if (parts.length <= 16) return parts.join("+");
    const mid = Math.floor(parts.length / 2);
    return "(" + sum(parts.slice(0, mid)) + ")+(" + sum(parts.slice(mid)) + ")";
  }
  return "select='" + sum(ranges) + "',setpts=N/(30*TB)";
}

/** Split only audio. All trims read one cleaned stream and fades consume no edit time. */
export function audioGraph(list: CutList) {
  const graph = [
    "[0:a:0]highpass=f=75,afftdn=nr=10:nf=-45,acompressor=threshold=-20dB:ratio=3:attack=8:release=120:makeup=2,apad=pad_dur=0.1,asplit=" +
      list.kept.length +
      list.kept.map((_, i) => "[a" + i + "]").join(""),
  ];
  list.kept.forEach(({ sourceStartMs: a, sourceEndMs: b }, i) => {
    const fade = Math.min(list.settings.joinFadeMs, (b - a) / 2) / 1000;
    const filters = [
      "[a" + i + "]atrim=start=" + a / 1000 + ":end=" + b / 1000,
      "asetpts=PTS-STARTPTS",
    ];
    if (fade && i > 0) filters.push("afade=t=in:d=" + fade);
    if (fade && i < list.kept.length - 1)
      filters.push("afade=t=out:st=" + ((b - a) / 1000 - fade) + ":d=" + fade);
    graph.push(filters.join(",") + "[k" + i + "]");
  });
  graph.push(
    list.kept.map((_, i) => "[k" + i + "]").join("") +
      "concat=n=" +
      list.kept.length +
      ":v=0:a=1[voice]",
  );
  return graph.join(";");
}

// https://ffmpeg.org/ffmpeg-formats.html#framemd5
/** Read decoded frame hashes in PTS order, rejecting gaps in a 30 fps stream. */
export function hashes(stdout: string) {
  const rows = stdout.split("\n").filter((line) => /^0,/.test(line));
  if (!stdout.includes("#tb 0: 1/30") || !rows.length) throw new Error("Expected a 30 fps picture");
  return rows.map((row, i) => {
    const fields = row.split(",");
    if (Number(fields[2]) !== i) throw new Error("Unexpected frame timestamp at " + i);
    return fields.at(-1)!.trim();
  });
}
async function frames(file: string, clipMs: number) {
  const { stdout } = await ffmpegOver(clipMs, [
    "-v",
    "error",
    "-i",
    resolve(file),
    "-map",
    "0:v:0",
    "-fps_mode",
    "passthrough",
    "-f",
    "framemd5",
    "-",
  ]);
  return hashes(stdout);
}

/** Compare the entire decoded edit, including both neighbours of every join. */
export function compareFrames(source: string[], cut: string[], list: CutList) {
  if (Math.abs((cut.length * 1000) / 30 - list.cutDurationMs) > FRAME_TOLERANCE_MS)
    throw new Error("Cut picture duration differs from list");
  let maxJoinErrorMs = 0;
  let range = 0;
  for (let i = 0; i < cut.length; i++) {
    const next = list.kept[range + 1];
    if (next && i === frame(next.cutStartMs)) {
      range++;
      maxJoinErrorMs = Math.max(maxJoinErrorMs, Math.abs((i * 1000) / 30 - next.cutStartMs));
    }
    const { sourceStartMs, cutStartMs } = list.kept[range]!;
    const expected = i + frame(sourceStartMs - cutStartMs);
    if (cut[i] !== source[expected])
      throw new Error(
        "Cut frame " + i + " differs from source frame " + expected + " at range " + range,
      );
  }
  if (range !== list.kept.length - 1) throw new Error("Missing join in cut");
  return Math.round(maxJoinErrorMs);
}

async function checkSource(file: string, list: CutList) {
  CutList.parse(list);
  if (
    (await digest(file)) !== list.sourceSha256 ||
    (await probe(file)).durationMs !== list.sourceDurationMs
  )
    throw new Error("Cut list belongs to another source");
}

/** Independently check a rendered edit against its master and list. */
export async function verifyCut(
  normalised: string,
  list: CutList,
  output: string,
): Promise<NonNullable<CutList["verified"]>> {
  await checkSource(normalised, list);
  const { durationMs: outputDurationMs } = await probe(output);
  if (Math.abs(outputDurationMs - list.cutDurationMs) > FRAME_TOLERANCE_MS)
    throw new Error("Cut duration differs from list");
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "a:0",
    "-show_entries",
    "stream=duration",
    "-of",
    "csv=p=0",
    resolve(output),
  ]);
  const audioMs = Number(stdout.trim()) * 1000;
  if (!Number.isFinite(audioMs) || Math.abs(audioMs - list.cutDurationMs) > FRAME_TOLERANCE_MS)
    throw new Error("Cut audio duration differs from list");
  const maxJoinErrorMs = compareFrames(
    await frames(normalised, list.sourceDurationMs),
    await frames(output, list.cutDurationMs),
    list,
  );
  return { outputSha256: await digest(output), outputDurationMs, maxJoinErrorMs };
}

/** Write cut.mp4 using one input and lossless picture coding so decoded hashes are exact. */
export async function renderCut(normalised: string, list: CutList, outDir: string) {
  await checkSource(normalised, list);

  const output = resolve(outDir, "cut.mp4");
  return writeMovie(normalised, output, async (staged) => {
    await ffmpegOver(list.sourceDurationMs, [
      "-v",
      "error",
      "-xerror",
      "-i",
      resolve(normalised),
      "-filter_complex",
      audioGraph(list),
      "-map",
      "0:v:0",
      "-map",
      "[voice]",
      "-vf",
      videoFilter(list),
      "-c:v",
      "libx264",
      "-threads",
      "4",
      "-preset",
      "veryfast",
      "-qp",
      "0",
      "-c:a",
      "aac",
      "-b:a",
      "256k",
      "-movflags",
      "+faststart",
      staged,
    ]);
    return verifyCut(normalised, list, staged);
  });
}
