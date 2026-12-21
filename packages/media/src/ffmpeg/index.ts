import { TARGET_LUFS } from "@studio/core";
import { resolve } from "node:path";
import { probe } from "./probe";
import { ffmpeg } from "./run";

export * from "./probe";

const loudnorm = "loudnorm=I=" + TARGET_LUFS + ":TP=-1.5:LRA=11";

async function analyze(file: string) {
  const { stderr } = await ffmpeg([
    "-i",
    resolve(file),
    "-af",
    loudnorm + ":print_format=json",
    "-f",
    "null",
    "-",
  ]);
  const stats = stderr.match(/\{\s*"input_i"[^}]*\}/)?.[0];
  if (!stats) throw new Error("FFmpeg did not report integrated loudness");
  return JSON.parse(stats) as Record<string, string>;
}

/** Measure integrated loudness in LUFS, including negative infinity for silence. */
export async function measureLoudness(file: string) {
  const { input_i } = await analyze(file);
  return input_i === "-inf" ? -Infinity : Number(input_i);
}

/** Apply two-pass EBU R128 normalization and resample the result to 48 kHz. */
export async function normalizeLoudness(input: string, output: string) {
  const stats = await analyze(input);
  if (!Number.isFinite(Number(stats.input_i)))
    throw new Error("Cannot normalize silence or a clip shorter than the loudness window");
  const filter = [
    loudnorm,
    "linear=true",
    "measured_I=" + stats.input_i,
    "measured_TP=" + stats.input_tp,
    "measured_LRA=" + stats.input_lra,
    "measured_thresh=" + stats.input_thresh,
    "offset=" + stats.target_offset,
  ].join(":");
  await ffmpeg([
    "-i",
    resolve(input),
    "-map",
    "0:a:0",
    "-af",
    filter,
    "-ar",
    "48000",
    resolve(output),
  ]);
}

/** Duck the bed with a copy of the voice and end the mix when narration ends. */
export async function mixNarration(voice: string, music: string, output: string) {
  const graph = [
    "[0:a]asplit[voice][key]",
    "[1:a]volume=0.22,apad[bed]",
    "[bed][key]sidechaincompress=threshold=0.015:ratio=8:attack=10:release=350[ducked]",
    "[voice][ducked]amix=inputs=2:duration=first:normalize=0[mix]",
  ].join(";");
  await ffmpeg([
    "-i",
    resolve(voice),
    "-i",
    resolve(music),
    "-filter_complex",
    graph,
    "-map",
    "[mix]",
    "-ar",
    "48000",
    resolve(output),
  ]);
}

const mp4 = ["-movflags", "+faststart", "-use_editlist", "0", "-f", "mp4"];
const h264 = ["-c:v", "libx264", "-pix_fmt", "yuv420p"];
const aac = ["-c:a", "aac", "-ar", "48000", "-b:a", "128k"];
// An installed Chrome hands frames over as JPEG, whose full colour range players misread.
const videoRange = "scale=out_range=tv,format=yuv420p";

/** Replace the picture's soundtrack with AAC, keeping compatible H.264 frames. */
export async function muxAudio(picture: string, sound: string, output: string) {
  const info = await probe(picture);
  const copy = info.videoCodec === "h264" && info.pixelFormat === "yuv420p";
  await ffmpeg([
    "-i",
    resolve(picture),
    "-i",
    resolve(sound),
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    ...(copy ? ["-c:v", "copy"] : ["-vf", videoRange, ...h264]),
    ...aac,
    ...mp4,
    resolve(output),
  ]);
}

/** Join like-sized scenes in order, retaining audio when all scenes have it. */
export async function concatVideos(files: string[], output: string) {
  if (!files.length) throw new Error("Need at least one scene");
  const audio = !!(await probe(files[0]!)).audioCodec;
  const inputs = files.flatMap((file) => ["-i", resolve(file)]);
  const ranged = files.map((_, i) => `[${i}:v]${videoRange}[v${i}];`).join("");
  const labels = files.map((_, i) => `[v${i}]` + (audio ? `[${i}:a]` : "")).join("");
  const graph = ranged + labels + "concat=n=" + files.length + ":v=1:a=" + Number(audio);
  await ffmpeg([
    ...inputs,
    "-filter_complex",
    graph,
    ...h264,
    ...(audio ? aac : []),
    ...mp4,
    resolve(output),
  ]);
}
