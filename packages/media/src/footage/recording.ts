import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { IntakeRefusal } from "@studio/core";
import { run } from "../ffmpeg/run";
import { writeMovie } from "./intake";
import type { Interval } from "./plan";
import { ffmpegOver } from "./process";

const SHORTEST_MS = 60_000;
const LONGEST_MS = 3 * 60 * 60_000;

// A long recording comes from an editor's own disk. The same formats as a clip, and nothing that
// can name another file.
const input = (file: string) => [
  "-protocol_whitelist",
  "file",
  "-format_whitelist",
  "mov,matroska,webm,avi,mpegts,mpeg,flv",
  "-i",
  resolve(file),
];

/** Read a long recording's length and check that it has a picture and a voice. Decodes nothing. */
export async function inspectRecording(
  file: string,
): Promise<{ durationMs: number } | IntakeRefusal> {
  const local: IntakeRefusal = {
    reason: "not_a_local_file",
    detail: "Choose a regular video file on this machine.",
  };
  if (/^[a-z][\w+.-]*:/i.test(file) || file.startsWith("//")) return local;
  if (!(await stat(file).catch(() => null))?.isFile()) return local;
  let read;
  try {
    const { stdout } = await run("ffprobe", [
      ...["-v", "error", "-show_entries"],
      "format=duration:stream=codec_type:stream_disposition=attached_pic",
      ...["-of", "json", ...input(file)],
    ]);
    read = JSON.parse(stdout) as {
      format: { duration?: string };
      streams: { codec_type: string; disposition?: { attached_pic?: number } }[];
    };
  } catch (error) {
    if (!(error instanceof Error && "cmd" in error)) throw error;
    return {
      reason: "unreadable",
      detail: "Studio cannot read this file. Export a fresh copy of the recording.",
    };
  }
  const { streams, format } = read;
  if (!streams.some((s) => s.codec_type === "video" && !s.disposition?.attached_pic))
    return { reason: "no_video", detail: "Choose a recording with a picture." };
  if (!streams.some((s) => s.codec_type === "audio"))
    return { reason: "no_audio", detail: "Choose a recording with sound." };
  const durationMs = Math.round(Number(format.duration) * 1000);
  if (!Number.isFinite(durationMs))
    return {
      reason: "unreadable",
      detail: "This file does not say how long it is. Export a fresh copy of the recording.",
    };
  if (durationMs < SHORTEST_MS)
    return {
      reason: "too_short",
      detail: "Choose a recording of at least one minute. Edit a shorter one as a clip.",
    };
  if (durationMs > LONGEST_MS)
    return { reason: "too_long", detail: "Choose a recording of three hours or less." };
  return { durationMs };
}

/** Write only the voice, as speech recognition reads it: about 115 MB for each hour. */
export async function extractVoice(file: string, durationMs: number, wav: string) {
  await ffmpegOver(durationMs, [
    ...["-v", "error", ...input(file), "-map", "0:a:0", "-vn"],
    // The same start and gap filling as a clip's working copy, so times mean the same in both.
    ...["-af", "aresample=16000:async=1:first_pts=0"],
    ...["-ac", "1", "-c:a", "pcm_s16le", resolve(wav)],
  ]);
}

/**
 * Split a recording into parts of about `partMs`, each ending in the longest silence near there. The
 * recogniser hears at most 30 seconds at once, and hears best when that starts with a sentence.
 */
export function partsOf(durationMs: number, quiet: readonly Interval[], partMs = 21_000) {
  const parts: Interval[] = [];
  let start = 0;
  while (durationMs - start > partMs * 1.35) {
    const from = start + partMs * 0.6,
      to = start + partMs * 1.35;
    const longest = quiet
      .filter((q) => q.sourceStartMs >= from && q.sourceEndMs <= to)
      .reduce<Interval | null>(
        (best, q) =>
          !best || q.sourceEndMs - q.sourceStartMs > best.sourceEndMs - best.sourceStartMs
            ? q
            : best,
        null,
      );
    const end = longest
      ? Math.round((longest.sourceStartMs + longest.sourceEndMs) / 2)
      : start + partMs;
    parts.push({ sourceStartMs: start, sourceEndMs: end });
    start = end;
  }
  parts.push({ sourceStartMs: start, sourceEndMs: durationMs });
  return parts;
}

/** Copy one stretch of a recording into a clip of its own, in the recording's size and colour. */
export async function extractMoment(
  file: string,
  { sourceStartMs, sourceEndMs }: Interval,
  out: string,
) {
  const length = sourceEndMs - sourceStartMs;
  await writeMovie(file, resolve(out), (staged) =>
    ffmpegOver(length, [
      // Seeking before the input decodes from the keyframe behind the start, so the cut is exact.
      ...["-v", "error", "-ss", String(sourceStartMs / 1000), "-t", String(length / 1000)],
      ...input(file),
      ...["-map", "0:V:0", "-map", "0:a:0", "-map_metadata", "-1"],
      // No pixel format is named: an HDR recording stays HDR until the edit maps its colours.
      ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "15"],
      ...["-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", staged],
    ]),
  );
}
