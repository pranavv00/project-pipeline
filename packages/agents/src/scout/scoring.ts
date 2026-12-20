import type { CandidateScores } from "@studio/core";
import type { OutlierMethod } from "@studio/db";

interface Sample {
  views: number;
  ageHours: number;
}
function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

// Cold start: assume square-root growth through day seven. Scale the author's
// other uploads to this age, or use a 10k first-day prior until one exists.
const growth = (hours: number) => Math.sqrt(Math.min(168, Math.max(1, hours)) / 24);
/** Compare views with the author’s age-matched median or estimate it at cold start. */
export function outlier(
  views: number | undefined,
  ageHours: number,
  history: Sample[],
): { value: number | null; method: OutlierMethod } {
  if (views === undefined || !Number.isFinite(ageHours) || ageHours < 0)
    return { value: null, method: null };
  const comparable = history.filter(
    (s) => Math.abs(s.ageHours - ageHours) <= Math.max(0.25, ageHours * 0.1),
  );
  const baseline = comparable.length
    ? median(comparable.map((s) => s.views))
    : growth(ageHours) *
      (history.length ? median(history.map((s) => s.views / growth(s.ageHours))) : 10000);
  return {
    value: views / Math.max(1, baseline),
    method: comparable.length ? "history" : "growth_curve",
  };
}
/** Return nonnegative views per hour or null without two time-separated samples. */
export function velocity(current: number | undefined, previous: number | undefined, hours: number) {
  return current === undefined || previous === undefined || !(hours > 0)
    ? null
    : Math.max(0, current - previous) / hours;
}
/** Clamp cosine distance to its valid range and preserve missing history as null. */
export function novelty(distance?: number) {
  return distance === undefined ? null : Math.min(2, Math.max(0, distance));
}
export const SCORE_WEIGHTS = { outlier: 35, velocity: 20, fit: 30, novelty: 15 };
/** Combine available signals on a 0–100 scale, defaulting to 50 without evidence. */
export function totalScore(s: Omit<CandidateScores, "total">) {
  const normalized = {
    outlier: s.outlier === null ? null : s.outlier / 5,
    velocity: s.velocity === null ? null : Math.log10(1 + s.velocity) / 4,
    fit: s.fit === null ? null : s.fit / 10,
    novelty: s.novelty,
  };
  let sum = 0,
    weight = 0;
  for (const key of Object.keys(SCORE_WEIGHTS) as (keyof typeof SCORE_WEIGHTS)[]) {
    const value = normalized[key];
    if (value === null) continue;
    sum += SCORE_WEIGHTS[key] * Math.min(1, Math.max(0, value));
    weight += SCORE_WEIGHTS[key];
  }
  return weight ? Math.round((100 * sum) / weight) : 50;
}
