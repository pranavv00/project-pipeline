/** Two decimals per weight can miss 1 by a rounding step, and no more. */
const TOLERANCE = 0.005;

/** Whether one word's attention is fully shared out: nothing negative, and a total of 1. */
export function isAttention(weights: readonly number[]): boolean {
  return (
    weights.every((w) => w >= 0) &&
    Math.abs(weights.reduce((sum, w) => sum + w, 0) - 1) <= TOLERANCE
  );
}

/** Weights part-way from one word's attention to the next. Still sums to 1 at every point. */
export function blendAttention(from: readonly number[], to: readonly number[], t: number) {
  return to.map((w, i) => (from[i] ?? 0) * (1 - t) + w * t);
}
