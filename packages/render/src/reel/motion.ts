import type { Beat, Cutaway, EditPlan, SpokenItem } from "@studio/core";

/** Clamps a frame-sampled tween. https://www.remotion.dev/docs/animating-properties */
export const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** Back-out ease with a per-element overshoot. */
export function back(t: number, amount: number) {
  const x = clamp(t) - 1;
  return 1 + x * x * ((amount + 1) * x + amount);
}

/** Cubic ease-out over a clamped tween. */
export const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3;

/** A repeatable value in [0, 1) for a seed. Looks never call Math.random. */
export function noise(seed: number, salt = 0) {
  const v = Math.sin(seed * 12.9898 + salt * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/** What a look's card is drawn from. */
export interface CardProps {
  plan: EditPlan;
  beat: Beat;
  cut: Cutaway;
  ms: number;
}

/** When a card shows one of its parts: on its first spoken word, never before the card itself. */
export function partOnset({ plan, cut }: Pick<CardProps, "plan" | "cut">, part: SpokenItem) {
  return Math.max(cut.startMs, plan.transcript.words[part.words.first]!.cutStartMs);
}

/** The card a look should draw at `ms` with its beat, or null while the footage plays. */
export function cardAt(plan: EditPlan, ms: number): CardProps | null {
  const cut = plan.cutaways.find((c) => ms >= c.startMs && ms < c.endMs);
  const beat = cut && plan.beats.find((b) => b.id === cut.beat);
  return cut && beat ? { plan, beat, cut, ms } : null;
}

/** True on the last output frame, where every word and figure must be resolved. */
export function isLastFrame(plan: EditPlan, frame: number, fps: number) {
  return frame >= Math.round((plan.cut.cutDurationMs * fps) / 1000) - 1;
}
