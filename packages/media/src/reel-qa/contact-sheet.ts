import { mkdir, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { ffmpeg, run } from "../ffmpeg/run";

const MAX_SHEET_BYTES = 400_000;
const QUALITY_LADDER = [4, 7, 10, 14, 18, 22, 27] as const;

export interface ContactSheetResult {
  path: string;
  sizeBytes: number;
  frameCount: number;
  durationMs: number;
  timestampsMs: number[];
  cols: number;
  rows: number;
}

interface SheetProbe {
  durationSec: number;
  width: number;
  height: number;
}

async function probeForSheet(file: string): Promise<SheetProbe> {
  const { stdout } = await run("ffprobe", [
    "-loglevel",
    "error",
    "-show_format",
    "-show_streams",
    "-select_streams",
    "v:0",
    "-of",
    "json",
    resolve(file),
  ]);
  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: { width?: number; height?: number; duration?: string }[];
  };
  const stream = parsed.streams?.[0];
  if (!stream) throw new Error(`No video stream found in ${file}`);
  const durationSec = Number(stream.duration ?? parsed.format?.duration);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error(`Could not determine duration for ${file}`);
  }
  return {
    durationSec,
    width: stream.width ?? 1080,
    height: stream.height ?? 1920,
  };
}

/**
 * Sample evenly spaced frames covering the entire duration — including the final
 * tenth of the video — and encode a single tiled JPEG strictly under 400 kB.
 * Docs: https://www.ffmpeg.org/ffmpeg-filters.html#tile
 */
export async function contactSheet(file: string, outPath: string): Promise<ContactSheetResult> {
  const input = resolve(file);
  const output = resolve(outPath);
  const info = await probeForSheet(input);
  await mkdir(dirname(output), { recursive: true });

  const portrait = info.height >= info.width;
  const cols = portrait ? 8 : 6;
  const rows = portrait ? 3 : 4;
  const frameCount = cols * rows;
  const endMarginSec = Math.min(0.25, info.durationSec * 0.02);
  const usableSec = Math.max(0, info.durationSec - endMarginSec);

  const timestampsSec = Array.from({ length: frameCount }, (_, i) =>
    frameCount === 1 ? 0 : (i * usableSec) / (frameCount - 1),
  );
  const widthLadder = portrait ? [216, 180, 144, 120] : [320, 260, 200, 160];

  // One fast-seeked input per timestamp covers arbitrarily long clips (including
  // the last seconds) without decoding every intermediate frame.
  const inputArgs = timestampsSec.flatMap((t) => ["-ss", t.toFixed(3), "-t", "1", "-i", input]);
  const concatInputs = timestampsSec.map((_, i) => `[v${i}]`).join("");

  let lastSize = 0;
  for (const cellWidth of widthLadder) {
    const mapStreams = timestampsSec
      .map((_, i) => `[${i}:v]trim=end_frame=1,setpts=PTS-STARTPTS,scale=${cellWidth}:-2[v${i}]`)
      .join(";");
    const graph =
      `${mapStreams};` +
      `${concatInputs}concat=n=${frameCount}:v=1:a=0,tile=${cols}x${rows}:padding=2:color=black[sheet]`;
    for (const q of QUALITY_LADDER) {
      await ffmpeg([
        ...inputArgs,
        "-filter_complex",
        graph,
        "-map",
        "[sheet]",
        "-frames:v",
        "1",
        "-q:v",
        String(q),
        output,
      ]);
      lastSize = (await stat(output)).size;
      if (lastSize <= MAX_SHEET_BYTES) {
        return {
          path: output,
          sizeBytes: lastSize,
          frameCount,
          durationMs: Math.round(info.durationSec * 1000),
          timestampsMs: timestampsSec.map((t) => Math.round(t * 1000)),
          cols,
          rows,
        };
      }
    }
  }

  throw new Error(
    `Could not compress contact sheet under ${MAX_SHEET_BYTES} bytes (got ${lastSize})`,
  );
}
