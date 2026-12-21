import { Easing, interpolate } from "remotion";
import type { CaptionToken, DesignTokens } from "@studio/core";
import type { SceneContext } from "./component-types";

/**
 * The motion language every component speaks. Three phases:
 *
 * - enter: elements arrive one after another, `staggerMs` apart, each over
 *   `enterMs` on the look's easing curve.
 * - hold: once in, the hero element drifts very slightly so a held frame is
 *   never frozen, and a number lands when the voice says it.
 * - exit: before a hard cut the whole scene leaves over `exitMs`, accelerating
 *   out. Fades, slides and wipes overlap the next scene instead (see
 *   transitions.tsx).
 *
 * Everything is a pure function of the frame, so any frame renders on its own.
 */

type Motion = DesignTokens["motion"];

/** The fixed steps of the language, in milliseconds, scaled by a look's enterMs where it makes sense. */
export const BEAT = {
  /** Minimum counting time after the supporting rows appear. */
  countMinMs: 520,
  /** Maximum counting time for a chart or receipt. */
  countMaxMs: 1500,
  /** How far ahead of the spoken number a chart starts its hero element. */
  leadMs: 450,
  /** The first scene starts this far into its own entrance, so frame 0 is never empty. */
  openingHeadStartMs: 260,
} as const;

/** Ease-out on the look's own curve. */
export function lookEasing(motion: Motion) {
  const [x1, y1, x2, y2] = motion.easing;
  return Easing.bezier(x1, y1, x2, y2);
}

/** Frames from milliseconds. */
export const msToFrames = (ms: number, fps: number) => (ms / 1000) * fps;

/**
 * Entry progress from 0 to 1 for the `index`-th element, using the look's
 * easing, duration and stagger.
 */
export function enter(
  frame: number,
  fps: number,
  motion: Motion,
  index = 0,
  delayMs = 0,
  durationMs = motion.enterMs,
): number {
  const start = msToFrames(delayMs + index * motion.staggerMs, fps);
  const length = Math.max(1, msToFrames(durationMs, fps));
  return interpolate(frame, [start, start + length], [0, 1], {
    easing: lookEasing(motion),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

/** Linear progress between two times in ms, clamped, eased by the look. */
export function between(frame: number, fps: number, motion: Motion, fromMs: number, toMs: number) {
  return interpolate(
    frame,
    [msToFrames(fromMs, fps), Math.max(msToFrames(fromMs, fps) + 1, msToFrames(toMs, fps))],
    [0, 1],
    { easing: lookEasing(motion), extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
}

/**
 * The frame a component should treat as now: the opening scene starts a little
 * way into its entrance, so the first frame of the video already shows the
 * hook instead of an empty ground.
 */
export function sceneFrame(
  frame: number,
  ctx: Pick<SceneContext, "fps" | "opening" | "tokens">,
): number {
  return ctx.opening ? frame + msToFrames(openingHeadMs(ctx.tokens), ctx.fps) : frame;
}

/**
 * How far into its own entrance the opening scene starts: far enough that the
 * hook's first lines are whole on frame 0. The scene's spoken lines are moved
 * by the same amount (scene.tsx), so whatever lands on the voice still does.
 */
export function openingHeadMs(tokens: DesignTokens): number {
  const m = tokens.motion;
  return Math.max(BEAT.openingHeadStartMs, m.enterMs * 1.1 + m.staggerMs * 3);
}

/** A very slow push on the hero element while it holds: 1.5 percent over ten seconds. */
export function holdDrift(frame: number, fps: number): number {
  return 1 + Math.min(0.015, (frame / fps) * 0.0015);
}

/** Exit progress, 0 while the scene holds and 1 when it is gone, for a scene that ends on a hard cut. */
export function exitProgress(
  frame: number,
  ctx: Pick<SceneContext, "fps" | "durationInFrames" | "tokens" | "endsOnCut">,
): number {
  if (!ctx.endsOnCut) return 0;
  const length = msToFrames(ctx.tokens.motion.exitMs, ctx.fps);
  const start = ctx.durationInFrames - length;
  return interpolate(frame, [start, ctx.durationInFrames], [0, 1], {
    easing: Easing.in((t) => Easing.cubic(t)),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

const digitsOf = (s: string) => s.replace(/[^\d]/g, "");

/**
 * When the voice finishes saying a number in this scene, in ms from the scene's
 * start: the caption token whose digits match. Null when it is never said.
 */
export function spokenAt(
  ctx: Pick<SceneContext, "lines">,
  value: string,
  edge: "start" | "end" = "end",
): number | null {
  const wanted = digitsOf(value);
  if (!wanted) return null;
  const tokens: CaptionToken[] = ctx.lines.flatMap((l) => l.captions);
  const exact = tokens.find((t) => digitsOf(t.text) === wanted);
  if (!exact) return null;
  return edge === "end" ? exact.endMs : exact.startMs;
}

/**
 * Standalone counters move immediately. Receipts wait for the preceding rows.
 * A spoken value lands on its final syllable, even early in a scene.
 * When the number is not spoken it lands `fallbackMs` into the scene.
 */
export function countProgress(
  frame: number,
  ctx: Pick<SceneContext, "fps" | "lines" | "tokens">,
  value: string,
  fallbackMs: number,
  startNotBeforeMs = 0,
): { progress: number; landMs: number } {
  const said = spokenAt(ctx, value);
  const standalone = startNotBeforeMs === 0;
  const earliest = standalone ? 1000 / ctx.fps : startNotBeforeMs + BEAT.countMinMs;
  const landMs = Math.max(earliest, said ?? fallbackMs);
  const startMs = standalone ? 0 : Math.max(startNotBeforeMs, landMs - BEAT.countMaxMs);
  const t = interpolate(
    frame,
    [msToFrames(startMs, ctx.fps), msToFrames(landMs, ctx.fps)],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    },
  );
  // A counter decelerates hard into its value, like a mechanical counter settling.
  return { progress: t >= 1 ? 1 : Math.min(0.999, Easing.out((x) => Easing.exp(x))(t)), landMs };
}

/** A short overshoot after a number lands: 1 at rest, up to `amount` above it just after. */
export function landPop(frame: number, fps: number, landMs: number, amount = 0.06): number {
  const f = frame - msToFrames(landMs, fps);
  if (f < 0) return 1;
  const length = msToFrames(420, fps);
  if (f > length) return 1;
  const t = f / length;
  return 1 + amount * Math.sin(Math.PI * t) * (1 - t);
}

/** Counts the number in a value like "₹1,240 Cr" or "42%" up from zero, keeping its prefix, suffix and grouping. */
export function countUp(value: string, progress: number): string {
  const match = /^(\D*?)(\d[\d,]*(?:\.\d+)?)(.*)$/.exec(value);
  if (!match || progress >= 1) return value;
  const [, prefix, number, suffix] = match as unknown as [string, string, string, string];
  const target = Number(number.replace(/,/g, ""));
  const decimals = number.split(".")[1]?.length ?? 0;
  const indian = /\d,\d\d,\d{3}/.test(number);
  const grouped = number.includes(",");
  // Keep the final digit for the beat, even if easing would round up early.
  const unit = 10 ** -decimals;
  const current = Math.max(0, Math.min(target - unit, target * progress));
  const formatted = grouped
    ? new Intl.NumberFormat(indian ? "en-IN" : "en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(current)
    : current.toFixed(decimals);
  const sign = Number(formatted.replace(/,/g, "")) === 0 ? prefix.replace(/[−+-]/, "") : prefix;
  return `${sign}${formatted}${suffix}`;
}

/**
 * When to reveal item `index` of `count`: on the first spoken word of the item,
 * when the voice says one, otherwise spread evenly over the first 70 percent
 * of the scene. Returns ms from the scene's start.
 */
export function revealTimes(
  ctx: Pick<SceneContext, "lines" | "durationInFrames" | "fps">,
  items: string[],
): number[] {
  const sceneMs = (ctx.durationInFrames / ctx.fps) * 1000;
  const even = items.map((_, i) => (sceneMs * 0.7 * i) / items.length);
  const words = ctx.lines.flatMap((l) => l.captions);
  const norm = (w: string) =>
    w
      .toLocaleLowerCase("en-IN")
      .replace(/[^\p{L}\p{N}\p{M}]/gu, "")
      .trim();
  const STOP = new Set(["the", "a", "an", "and", "of", "to", "in", "is", "on", "for", "it", "by"]);
  let from = 0;
  const times = items.map((item, i) => {
    const keys = new Set(
      item
        .split(/\s+/)
        .map(norm)
        .filter((w) => w.length > 2 && !STOP.has(w)),
    );
    for (let j = from; j < words.length; j++) {
      if (keys.has(norm(words[j]!.text))) {
        from = j + 1;
        return Math.max(0, words[j]!.startMs - 120);
      }
    }
    return even[i]!;
  });
  // Never out of order, and never two items in the same breath.
  for (let i = 1; i < times.length; i++) times[i] = Math.max(times[i]!, times[i - 1]! + 240);
  return times;
}

/**
 * When the voice starts saying a word or phrase in this scene, in ms from the
 * scene's start, matching the caption tokens case- and punctuation-blind.
 * Null when it is never said.
 */
export function wordSpokenAt(ctx: Pick<SceneContext, "lines">, phrase: string): number | null {
  const norm = (w: string) =>
    w
      .toLocaleLowerCase("en-IN")
      .replace(/[^\p{L}\p{N}\p{M}]/gu, "")
      .trim();
  const wanted = phrase.split(/\s+/).map(norm).filter(Boolean);
  if (wanted.length === 0) return null;
  const words = ctx.lines.flatMap((l) => l.captions);
  for (let i = 0; i + wanted.length <= words.length; i++) {
    if (wanted.every((w, j) => norm(words[i + j]!.text) === w)) return words[i]!.startMs;
  }
  return null;
}
