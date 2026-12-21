/** Clamps a frame-sampled tween. https://www.remotion.dev/docs/animating-properties */
export const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** Back-out ease with the recipe's per-element overshoot. */
export function back(t: number, amount: number) {
  const x = clamp(t) - 1;
  return 1 + x * x * ((amount + 1) * x + amount);
}

/** The one-word swap shared by graph paper and chest type. */
export function swap(age: number, duration = 140) {
  const p = back(age / duration, 2.2);
  return {
    opacity: clamp(p),
    transform: `translateY(${24 * (1 - p)}px) scale(${0.84 + 0.16 * p})`,
  };
}
