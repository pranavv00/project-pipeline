import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import {
  ClipProbe,
  FRAME_TOLERANCE_MS,
  NormalisedClip,
  NORMALISED_FORMAT,
  type IntakeRefusal,
} from "@studio/core";
import { probe } from "../ffmpeg";
import { run, ffmpeg } from "../ffmpeg/run";
import { ffmpegOver } from "./process";

/** Hash large files without loading them into the JS heap. */
export async function digest(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

// Restrict auto-probing to self-contained media. A local playlist could point elsewhere.
// https://ffmpeg.org/ffmpeg-formats.html#Format-Options
function input(file: string) {
  return [
    "-protocol_whitelist",
    "file",
    "-format_whitelist",
    "mov,matroska,webm,avi,mpegts,mpeg,flv,wav,mp3,aac,ogg,flac,3gp",
    "-i",
    resolve(file),
  ];
}
interface Stream {
  codec_type: string;
  codec_name?: string;
  width: number;
  height: number;
  sample_aspect_ratio?: string;
  pix_fmt?: string;
  bits_per_raw_sample?: string;
  color_transfer?: string;
  avg_frame_rate: string;
  channels: number;
  sample_rate: string;
  disposition?: { attached_pic: number };
  side_data_list?: { rotation?: number }[];
}
function ratio(value?: string) {
  const [a, b] = value?.split(/[:/]/).map(Number) ?? [];
  return a && b ? a / b : 0;
}

// Compare presentation times in display order (B frames arrive out of order).
// https://ffmpeg.org/ffprobe.html#Main-options
async function cadence(file: string) {
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "V:0",
    "-show_packets",
    "-show_entries",
    "packet=pts",
    "-of",
    "csv=p=0",
    ...input(file),
  ]);
  const pts = stdout
    .split("\n")
    .filter((line) => /^-?\d+/.test(line))
    .map((line) => parseInt(line, 10))
    .sort((a, b) => a - b);
  let min = Infinity,
    max = -Infinity;
  for (let i = 1; i < pts.length; i++) {
    const step = pts[i]! - pts[i - 1]!;
    min = Math.min(min, step);
    max = Math.max(max, step);
  }
  // One tick of rounding is common in millisecond time bases.
  return {
    count: pts.length,
    variable: max - min > 1,
  };
}
const unsupported: IntakeRefusal = {
  reason: "unsupported",
  detail:
    "Studio cannot read this kind of video. Export the clip as H.264 video with AAC sound and try again.",
};

/** Inspect a local recording and test both decoders before admitting it. */
export async function inspectClip(file: string): Promise<ClipProbe | IntakeRefusal> {
  const local: IntakeRefusal = {
    reason: "not_a_local_file",
    detail: "Studio could not find this recording. Choose a regular video file on this computer.",
  };
  if (/^[a-z][\w+.-]*:/i.test(file) || file.startsWith("//")) return local;
  try {
    const info = await stat(file);
    if (!info.isFile()) return local;
    const { stdout } = await run("ffprobe", [
      "-v",
      "error",
      "-show_format",
      "-show_streams",
      "-of",
      "json",
      ...input(file),
    ]);
    const { streams, format } = JSON.parse(stdout) as {
      streams: Stream[];
      format: { duration: string; format_name: string; tags?: { major_brand?: string } };
    };
    const v = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
    const a = streams.find((s) => s.codec_type === "audio");
    if (!v) return {
        reason: "no_video",
        detail: "This recording has no picture. Choose a video of you talking.",
      };
    if (!a) return {
        reason: "no_audio",
        detail: "This recording has no sound. Choose one filmed with the microphone on.",
      };
    const durationMs = Math.round(Number(format.duration) * 1000);
    if (durationMs < 3000)
      return { reason: "too_short", detail: "This recording is under three seconds. Choose a longer one." };
    if (durationMs > 600000)
      return { reason: "too_long", detail: "This recording is over ten minutes. Trim it to ten minutes or less." };
    if (!v.codec_name || !a.codec_name || !v.pix_fmt) return unsupported;
    // ffprobe reports the display matrix rotation in degrees anticlockwise (an
    // iPhone portrait clip reports -90). Stored made positive: -90 becomes 270.
    // https://ffmpeg.org/ffprobe-all.html#Main-options (side_data_list, displaymatrix)
    const rotation =
      (((v.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? 0) % 360) + 360) %
      360;
    const w = Math.round(v.width * (ratio(v.sample_aspect_ratio) || 1));
    const timing = await cadence(file);
    if (!timing.count) return unsupported;
    try {
      await ffmpeg([
        "-v",
        "error",
        "-xerror",
        ...input(file),
        "-map",
        "0:V:0",
        "-map",
        "0:a:0",
        "-t",
        "0.25",
        "-f",
        "null",
        "-",
      ]);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === undefined) throw error;
      return unsupported;
    }
    const transfer = v.color_transfer;
    const result = ClipProbe.safeParse({
      container:
        format.tags?.major_brand?.trim() === "qt"
          ? "mov"
          : format.format_name.startsWith("mov")
            ? "mp4"
            : format.format_name.split(",")[0],
      videoCodec: v.codec_name,
      audioCodec: a.codec_name,
      codedWidth: v.width,
      codedHeight: v.height,
      rotation,
      width: rotation % 180 ? v.height : w,
      height: rotation % 180 ? w : v.height,
      durationMs,
      frameRate: {
        average: ratio(v.avg_frame_rate) || (timing.count * 1000) / durationMs,
        variable: timing.variable,
      },
      pixelFormat: v.pix_fmt,
      transfer:
        transfer === "arib-std-b67"
          ? "hlg"
          : transfer === "smpte2084"
            ? "pq"
            : transfer && transfer !== "unknown"
              ? "sdr"
              : "unknown",
      bitDepth:
        Number(v.bits_per_raw_sample) || Number(v.pix_fmt.match(/(\d\d)(?:le|be)$/)?.[1]) || 8,
      audio: { sampleRate: Number(a.sample_rate), channels: a.channels },
      sizeBytes: info.size,
    });
    return result.success ? result.data : unsupported;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return local;
    if (code === undefined || (error as { killed?: boolean }).killed) throw error;
    return {
      reason: "unreadable",
      detail:
        "Studio could not read this recording. It may be damaged, cut short or not a video. Export a fresh copy and try again.",
    };
  }
}

/** Build the picture transform after FFmpeg's display-matrix autorotation. */
export function picture(p: ClipProbe) {
  const hdr = p.transfer === "pq" || p.transfer === "hlg";
  // https://ffmpeg.org/ffmpeg-filters.html#tonemap requires linear float RGB.
  return [
    "fps=30:start_time=0",
    ...(hdr
      ? [
          "scale=in_color_matrix=bt2020:in_primaries=bt2020:out_transfer=linear:out_primaries=bt709",
          "format=gbrpf32le",
          "tonemap=hable:peak=10",
        ]
      : []),
    "scale=" +
      2 * Math.round(p.width / 2) +
      ":" +
      2 * Math.round(p.height / 2) +
      (hdr ? ":in_transfer=linear" : "") +
      ":out_range=tv:out_color_matrix=bt709:out_primaries=bt709:out_transfer=bt709",
    "setsar=1",
    "format=yuv420p",
    "tpad=stop_mode=clone:stop=-1",
  ].join(",");
}

/** Publish a completed file atomically without following an output alias back to the input. */
export async function writeMovie<T>(
  source: string,
  output: string,
  write: (path: string) => Promise<T>,
) {
  const dir = dirname(output);
  await mkdir(dir, { recursive: true });
  const original = await stat(source);
  const existing = await stat(output).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (existing?.dev === original.dev && existing.ino === original.ino)
    throw new Error("Choose an output separate from the source");
  const work = await mkdtemp(resolve(dir, ".encode-"));
  try {
    const staged = resolve(work, "movie.mp4");
    const result = await write(staged);
    await rename(staged, output);
    return result;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Write the editing master. Its storageKey is a local path until the pipeline stores it. */
export async function normaliseClip(
  file: string,
  p: ClipProbe,
  outDir: string,
): Promise<NormalisedClip> {
  const out = resolve(outDir, "normalised.mp4");
  return writeMovie(file, out, async (staged) => {
    const duration = Math.round((p.durationMs * 30) / 1000) / 30;
    await ffmpegOver(p.durationMs, [
      "-v",
      "error",
      "-xerror",
      ...input(file),
      "-map",
      "0:V:0",
      "-map",
      "0:a:0",
      "-map_metadata",
      "-1",
      "-vf",
      picture(p),
      "-af",
      "aresample=48000:async=1:first_pts=0,apad",
      "-t",
      String(duration),
      "-c:v",
      "libx264",
      "-threads",
      "4",
      "-preset",
      "veryfast",
      "-crf",
      "15",
      "-g",
      "30",
      "-color_range",
      "tv",
      "-colorspace",
      "bt709",
      "-color_primaries",
      "bt709",
      "-color_trc",
      "bt709",
      "-c:a",
      "aac",
      "-ac",
      "2",
      "-ar",
      "48000",
      "-b:a",
      "256k",
      "-movflags",
      "+faststart",
      staged,
    ]);
    const { width, height, durationMs, fps } = await probe(staged);
    if (
      Math.abs(durationMs - p.durationMs) > 3 * FRAME_TOLERANCE_MS ||
      fps !== NORMALISED_FORMAT.fps
    )
      throw new Error("Editing master changed duration or cadence");
    return NormalisedClip.parse({
      storageKey: out,
      sha256: await digest(staged),
      width,
      height,
      durationMs,
      fps,
    });
  });
}
