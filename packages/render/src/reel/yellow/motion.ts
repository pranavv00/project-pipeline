import { back, clamp } from "../motion";

export { back, clamp };

/** The one-word swap shared by graph paper and chest type. */
export function swap(age: number, duration = 140) {
  const p = back(age / duration, 2.2);
  return {
    opacity: clamp(p),
    transform: `translateY(${24 * (1 - p)}px) scale(${0.84 + 0.16 * p})`,
  };
}
