import { resolve } from "node:path";
import { ffmpeg, run } from "../ffmpeg/run";

export interface StreamSummary {
  videoCodec: string | null;
  pixelFormat: string | null;
  width: number;
  height: number;
  videoDurationSec: number | null;
  audioCodec: string | null;
  sampleRate: number | null;
  channels: number;
  audioDurationSec: number | null;
  formatDurationSec: number | null;
  frameTimestampsSec: number[];
}

export interface IntervalSec {
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface SignalScan {
  loudnessLufs: number | null;
  loudnessRangeLu: number | null;
  truePeakDbfs: number | null;
  blackStretches: IntervalSec[];
  frozenStretches: IntervalSec[];
}

interface RawStream {
  codec_type?: string;
  codec_name?: string;
  pix_fmt?: string;
  width?: number;
  height?: number;
  sample_rate?: string;
  channels?: number;
  duration?: string;
}

interface RawProbe {
  format?: { duration?: string };
  streams?: RawStream[];
}

function finiteNumber(value: string | undefined): number | null {
  if (!value || value === "N/A") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function parseEbuNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  if (raw === "-inf" || raw === "-∞") return -Infinity;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Inspect per-stream properties and every decoded video frame timestamp.
 * Docs: https://www.ffmpeg.org/ffprobe.html
 */
export async function probeStreamsAndFrames(file: string): Promise<StreamSummary> {
  const path = resolve(file);
  const { stdout: metaOut } = await run("ffprobe", [
    "-loglevel",
    "error",
    "-show_format",
    "-show_streams",
    "-of",
    "json",
    path,
  ]);
  const parsed = JSON.parse(metaOut) as RawProbe;
  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");

  let frameTimestampsSec: number[] = [];
  let inferredVideoDuration: number | null = null;
  if (video) {
    // Check presentation timestamps per frame rather than header r_frame_rate,
    // which stays 30/1 even on variable-frame-rate files.
    const { stdout: framesOut } = await run("ffprobe", [
      "-loglevel",
      "error",
      "-select_streams",
      "v:0",
      "-show_frames",
      "-show_entries",
      "frame=best_effort_timestamp_time,duration_time",
      "-of",
      "csv=p=0",
      path,
    ]);
    let lastEnd: number | null = null;
    const timestamps: number[] = [];
    for (const line of framesOut.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const [ptsRaw, durRaw] = trimmed.split(",");
      const pts = finiteNumber(ptsRaw);
      const dur = finiteNumber(durRaw);
      if (pts !== null) {
        timestamps.push(pts);
        lastEnd = pts + (dur ?? 0);
      }
    }
    frameTimestampsSec = timestamps;
    inferredVideoDuration = lastEnd;
  }

  return {
    videoCodec: video?.codec_name ?? null,
    pixelFormat: video?.pix_fmt ?? null,
    width: video?.width ?? 0,
    height: video?.height ?? 0,
    videoDurationSec: finiteNumber(video?.duration) ?? inferredVideoDuration,
    audioCodec: audio?.codec_name ?? null,
    sampleRate: finiteNumber(audio?.sample_rate),
    channels: audio?.channels ?? 0,
    audioDurationSec: finiteNumber(audio?.duration),
    formatDurationSec: finiteNumber(parsed.format?.duration),
    frameTimestampsSec,
  };
}

/**
 * Measure black stretches, frozen stretches, integrated loudness, and true peak
 * in one FFmpeg decode pass.
 * Docs: https://www.ffmpeg.org/ffmpeg-filters.html#blackdetect
 *       https://www.ffmpeg.org/ffmpeg-filters.html#freezedetect
 *       https://www.ffmpeg.org/ffmpeg-filters.html#ebur128
 */
export async function scanSignals(
  file: string,
  options: {
    hasVideo: boolean;
    hasAudio: boolean;
    videoDurationSec: number | null;
    blackDurationSec: number;
    blackPixelThreshold: number;
    blackPictureThreshold: number;
    freezeDurationSec: number;
    freezeNoise: number;
  },
): Promise<SignalScan> {
  const args = ["-i", resolve(file)];
  if (options.hasVideo) {
    args.push(
      "-vf",
      `blackdetect=d=${options.blackDurationSec}:pix_th=${options.blackPixelThreshold}:pic_th=${options.blackPictureThreshold},freezedetect=n=${options.freezeNoise}:d=${options.freezeDurationSec}`,
    );
  } else {
    args.push("-vn");
  }
  if (options.hasAudio) {
    args.push("-af", "ebur128=peak=true:framelog=quiet");
  } else {
    args.push("-an");
  }
  args.push("-f", "null", "-");

  const { stderr } = await ffmpeg(args);

  const blackStretches: IntervalSec[] = [];
  for (const match of stderr.matchAll(
    /black_start:([\d.]+)\s+black_end:([\d.]+)\s+black_duration:([\d.]+)/g,
  )) {
    blackStretches.push({
      startSec: Number(match[1]),
      endSec: Number(match[2]),
      durationSec: Number(match[3]),
    });
  }

  const frozenStretches: IntervalSec[] = [];
  let openFreezeStart: number | null = null;
  for (const line of stderr.split(/\r?\n/)) {
    const startMatch = line.match(/lavfi\.freezedetect\.freeze_start:\s*([\d.]+)/);
    if (startMatch) {
      openFreezeStart = Number(startMatch[1]);
      continue;
    }
    const endMatch = line.match(/lavfi\.freezedetect\.freeze_end:\s*([\d.]+)/);
    if (endMatch && openFreezeStart !== null) {
      const endSec = Number(endMatch[1]);
      frozenStretches.push({
        startSec: openFreezeStart,
        endSec,
        durationSec: endSec - openFreezeStart,
      });
      openFreezeStart = null;
    }
  }
  // FFmpeg omits freeze_end when the video stays frozen through EOF.
  if (openFreezeStart !== null && options.videoDurationSec !== null) {
    const endSec = options.videoDurationSec;
    if (endSec > openFreezeStart) {
      frozenStretches.push({
        startSec: openFreezeStart,
        endSec,
        durationSec: endSec - openFreezeStart,
      });
    }
  }

  let loudnessLufs: number | null = null;
  let loudnessRangeLu: number | null = null;
  let truePeakDbfs: number | null = null;
  if (options.hasAudio) {
    const summaryStart = stderr.lastIndexOf("Summary:");
    const summary = summaryStart >= 0 ? stderr.slice(summaryStart) : stderr;
    loudnessLufs = parseEbuNumber(summary.match(/\bI:\s*(-inf|-?[\d.]+)\s*LUFS/)?.[1]);
    loudnessRangeLu = parseEbuNumber(summary.match(/\bLRA:\s*(-inf|-?[\d.]+)\s*LU/)?.[1]);
    truePeakDbfs = parseEbuNumber(summary.match(/\bPeak:\s*(-inf|-?[\d.]+)\s*dBFS/)?.[1]);
  }

  return {
    loudnessLufs,
    loudnessRangeLu,
    truePeakDbfs,
    blackStretches,
    frozenStretches,
  };
}
