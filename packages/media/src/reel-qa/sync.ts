import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ffmpeg, temporary } from "../ffmpeg/run";

const SAMPLE_RATE = 8000;
const SAMPLES_PER_MS = SAMPLE_RATE / 1000;
const ENVELOPE_WINDOW_MS = 5;

export interface SyncWindowResult {
  position: "start" | "middle" | "end";
  windowStartMs: number;
  windowEndMs: number;
  /** Positive means `file` lags behind `cutFile` (voice arrives late). */
  offsetMs: number | null;
  correlation: number;
  measured: boolean;
}

async function decodeMonoPcm(file: string, outPath: string): Promise<Int16Array> {
  await ffmpeg([
    "-i",
    resolve(file),
    "-vn",
    "-ac",
    "1",
    "-ar",
    String(SAMPLE_RATE),
    "-f",
    "s16le",
    outPath,
  ]);
  const buf = await readFile(outPath);
  const sampleCount = Math.floor(buf.byteLength / 2);
  const samples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) samples[i] = buf.readInt16LE(i * 2);
  return samples;
}

/** Build a 1 ms RMS envelope smoothed over 5 ms windows using a prefix sum. */
function computeEnvelope(samples: Int16Array): Float64Array {
  const framesMs = Math.floor(samples.length / SAMPLES_PER_MS);
  if (framesMs === 0) return new Float64Array(0);
  const prefix = new Float64Array(framesMs + 1);
  for (let ms = 0; ms < framesMs; ms++) {
    let sumSq = 0;
    const base = ms * SAMPLES_PER_MS;
    for (let s = 0; s < SAMPLES_PER_MS; s++) {
      const v = samples[base + s]! / 32768;
      sumSq += v * v;
    }
    prefix[ms + 1] = prefix[ms]! + sumSq / SAMPLES_PER_MS;
  }
  const half = Math.floor(ENVELOPE_WINDOW_MS / 2);
  const env = new Float64Array(framesMs);
  for (let ms = 0; ms < framesMs; ms++) {
    const a = Math.max(0, ms - half);
    const b = Math.min(framesMs, ms + half + 1);
    env[ms] = Math.sqrt((prefix[b]! - prefix[a]!) / (b - a));
  }
  return env;
}

function correlateWindow(
  cutEnv: Float64Array,
  fileEnv: Float64Array,
  startMs: number,
  endMs: number,
  maxLagMs: number,
): { lagMs: number; correlation: number; measurable: boolean } {
  let bestLag = 0;
  let bestCorr = -Infinity;
  let sawVariance = false;

  for (let lag = -maxLagMs; lag <= maxLagMs; lag++) {
    const lo = Math.max(startMs, -lag);
    const hi = Math.min(endMs, fileEnv.length - lag);
    const n = hi - lo;
    if (n < 50) continue;

    let sumA = 0;
    let sumB = 0;
    for (let t = lo; t < hi; t++) {
      sumA += cutEnv[t]!;
      sumB += fileEnv[t + lag]!;
    }
    const meanA = sumA / n;
    const meanB = sumB / n;

    let num = 0;
    let varA = 0;
    let varB = 0;
    for (let t = lo; t < hi; t++) {
      const da = cutEnv[t]! - meanA;
      const db = fileEnv[t + lag]! - meanB;
      num += da * db;
      varA += da * da;
      varB += db * db;
    }
    const denom = Math.sqrt(varA * varB);
    if (denom < 1e-8) continue;
    sawVariance = true;

    const corr = num / denom;
    if (
      corr > bestCorr + 1e-6 ||
      (Math.abs(corr - bestCorr) <= 1e-6 && Math.abs(lag) < Math.abs(bestLag))
    ) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  return sawVariance
    ? { lagMs: bestLag, correlation: bestCorr, measurable: true }
    : { lagMs: 0, correlation: 0, measurable: false };
}

/**
 * Cross-correlate the rendered file's audio envelope against the cut file's voice
 * envelope at the start, middle, and end.
 */
export async function measureVoiceSync(
  file: string,
  cutFile: string,
  options: { maxSearchLagMs: number; windowMs: number },
): Promise<SyncWindowResult[]> {
  return temporary(async (dir) => {
    const [filePcm, cutPcm] = await Promise.all([
      decodeMonoPcm(file, join(dir, "file.pcm")),
      decodeMonoPcm(cutFile, join(dir, "cut.pcm")),
    ]);
    const fileEnv = computeEnvelope(filePcm);
    const cutEnv = computeEnvelope(cutPcm);
    const lengthMs = Math.min(fileEnv.length, cutEnv.length);
    if (lengthMs < 100) {
      return (["start", "middle", "end"] as const).map((position) => ({
        position,
        windowStartMs: 0,
        windowEndMs: lengthMs,
        offsetMs: null,
        correlation: 0,
        measured: false,
      }));
    }

    const span = Math.min(options.windowMs, Math.max(200, Math.floor(lengthMs / 3)));
    const midStart = Math.max(0, Math.floor((lengthMs - span) / 2));
    const endStart = Math.max(0, lengthMs - span);
    const windows: Array<{ position: "start" | "middle" | "end"; startMs: number; endMs: number }> =
      [
        { position: "start", startMs: 0, endMs: span },
        { position: "middle", startMs: midStart, endMs: midStart + span },
        { position: "end", startMs: endStart, endMs: endStart + span },
      ];

    return windows.map((w) => {
      const result = correlateWindow(cutEnv, fileEnv, w.startMs, w.endMs, options.maxSearchLagMs);
      return {
        position: w.position,
        windowStartMs: w.startMs,
        windowEndMs: w.endMs,
        offsetMs: result.measurable ? result.lagMs : null,
        correlation: result.correlation,
        measured: result.measurable,
      };
    });
  });
}
