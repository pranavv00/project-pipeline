import {
  CutList,
  CutSettings,
  FOOTAGE_SCHEMA_VERSION,
  type IntakeRefusal,
  type CutReason,
} from "@studio/core";
import { resolve } from "node:path";
import { probe } from "../ffmpeg";
import { ffmpegOver } from "./process";

export const REEL_SETTINGS: CutSettings = {
  silenceThresholdDb: -32,
  minSilenceMs: 450,
  padMs: 120,
  minKeepMs: 250,
  joinFadeMs: 8,
};
export interface Interval {
  sourceStartMs: number;
  sourceEndMs: number;
}
export interface CutInput {
  sourceDurationMs: number;
  sourceSha256: string;
  silences: readonly Interval[];
  operatorDrops?: readonly Interval[];
  settings?: CutSettings;
}
const empty: IntakeRefusal = {
  reason: "no_speech",
  detail:
    "Studio heard less than one second of speech. Choose a clip where you talk, or cut less of it.",
};
function audible(duration: number, ranges: readonly Interval[]) {
  return duration - ranges.reduce((sum, r) => sum + r.sourceEndMs - r.sourceStartMs, 0);
}

/** Measure pauses and reject near-empty recordings before adding any padding. */
export async function detectSilences(
  file: string,
  settings = REEL_SETTINGS,
): Promise<Interval[] | IntakeRefusal> {
  const { minSilenceMs, silenceThresholdDb } = CutSettings.parse(settings);
  const { durationMs } = await probe(file);
  // Short gaps count towards quiet time even when they are too brief to cut.
  const filter =
    "silencedetect=noise=" + silenceThresholdDb + "dB:d=" + Math.min(50, minSilenceMs) / 1000;
  const { stderr } = await ffmpegOver(durationMs, [
    "-i",
    resolve(file),
    "-map",
    "0:a:0",
    "-af",
    filter,
    "-f",
    "null",
    "-",
  ]);
  const ranges: Interval[] = [];
  let start: number | undefined;
  for (const match of stderr.matchAll(/silence_(start|end):\s*([-+.\deE]+)/g)) {
    const at = Math.min(durationMs, Math.max(0, Math.round(Number(match[2]) * 1000)));
    if (match[1] === "start") start = at;
    else if (start !== undefined) {
      ranges.push({ sourceStartMs: start, sourceEndMs: at });
      start = undefined;
    }
  }
  if (start !== undefined) ranges.push({ sourceStartMs: start, sourceEndMs: durationMs });
  if (audible(durationMs, ranges) < 1000) return empty;
  return ranges.filter((r) => r.sourceEndMs - r.sourceStartMs >= minSilenceMs);
}

function union(input: readonly Interval[], duration: number) {
  const result: Interval[] = [];
  for (const { sourceStartMs: a, sourceEndMs: b } of [...input].sort(
    (a, b) => a.sourceStartMs - b.sourceStartMs,
  )) {
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || b > duration || a >= b)
      throw new RangeError("Invalid source interval");
    const last = result.at(-1);
    if (last && last.sourceEndMs >= a) last.sourceEndMs = Math.max(last.sourceEndMs, b);
    else result.push({ sourceStartMs: a, sourceEndMs: b });
  }
  return result;
}

/** Tile source time once, giving explicit operator decisions priority over detected pauses. */
export function planCut(input: CutInput): CutList | IntakeRefusal {
  const { sourceDurationMs: duration, sourceSha256 } = input;
  const settings = CutSettings.parse(input.settings ?? REEL_SETTINGS);
  const quiet = union(input.silences, duration);
  if (audible(duration, quiet) < 1000) return empty;
  const drops = union(input.operatorDrops ?? [], duration);
  const pauses = quiet
    .filter((r) => r.sourceEndMs - r.sourceStartMs >= settings.minSilenceMs)
    .map((r) => ({
      sourceStartMs: r.sourceStartMs === 0 ? 0 : r.sourceStartMs + settings.padMs,
      sourceEndMs: r.sourceEndMs === duration ? duration : r.sourceEndMs - settings.padMs,
    }))
    .filter((r) => r.sourceStartMs < r.sourceEndMs);
  const edges = [
    ...new Set([
      0,
      duration,
      ...[...drops, ...pauses].flatMap((r) => [r.sourceStartMs, r.sourceEndMs]),
    ]),
  ].sort((a, b) => a - b);
  const kept: (Interval & { cutStartMs: number })[] = [];
  const removed: (Interval & { why: CutReason })[] = [];
  let cutDurationMs = 0;
  let drop = 0,
    pause = 0;
  for (let i = 1; i < edges.length; i++) {
    const a = edges[i - 1]!,
      b = edges[i]!;
    while (drops[drop] && drops[drop]!.sourceEndMs <= a) drop++;
    while (pauses[pause] && pauses[pause]!.sourceEndMs <= a) pause++;
    const why =
      drops[drop] && drops[drop]!.sourceStartMs <= a
        ? "operator_drop"
        : pauses[pause] && pauses[pause]!.sourceStartMs <= a
          ? "silence"
          : b - a < settings.minKeepMs
            ? "short_fragment"
            : null;
    if (why) {
      const last = removed.at(-1);
      if (last?.why === why && last.sourceEndMs === a) last.sourceEndMs = b;
      else removed.push({ sourceStartMs: a, sourceEndMs: b, why });
    } else {
      kept.push({ sourceStartMs: a, sourceEndMs: b, cutStartMs: cutDurationMs });
      cutDurationMs += b - a;
    }
  }
  if (!kept.length) return empty;
  return CutList.parse({
    schemaVersion: FOOTAGE_SCHEMA_VERSION,
    sourceSha256,
    sourceDurationMs: duration,
    cutDurationMs,
    settings,
    kept,
    removed,
    verified: null,
  });
}
