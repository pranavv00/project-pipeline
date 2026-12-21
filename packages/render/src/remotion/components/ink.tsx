import { useId, type CSSProperties, type ReactNode } from "react";
import type { DesignTokens } from "@studio/core";
import type { Rect, Stage } from "../../layout/safe-area";
import { stack, type FontChoice, type PlacedText, type TextSpec } from "../../layout/text";
import type { SceneContext } from "../component-types";
import { lookEasing, msToFrames } from "../motion";
import { fontCss, inkOn, luminance, readableOn } from "../ui";

/**
 * How a drawn part wears a look. The same gear is hatched like an engraving on
 * paper, lit like a tube on a terminal, glowing on navy and flat on white.
 */
export type Hand = "print" | "screen" | "glow" | "flat";
type Tone = "text" | "accent" | "alt" | "muted";
export interface Ink {
  hand: Hand;
  c: DesignTokens["colors"];
  /** The second accent, or the text colour where it would not read on the ground. */
  alt: string;
  /** Right and wrong, in a colour that reads on this ground. */
  good: string;
  bad: string;
  /** Text on a solid accent fill. */
  onAccent: string;
  onAlt: string;
  /** A shaded fill in a colour, light (1) to heavy (3). */
  tone: (name: Tone, strength: 1 | 2 | 3) => string;
  defs: ReactNode;
}

const HATCH_GAP = { 1: 11, 2: 7, 3: 4.5 } as const;
const WASH = { 1: "1c", 2: "38", 3: "66" } as const;
const TONES = ["text", "accent", "alt", "muted"] as const;
const STRENGTHS = [1, 2, 3] as const;

export function useInk(tokens: DesignTokens): Ink {
  // Two looks can be on screen at once (flash_montage), so pattern ids must not be shared.
  const id = "ink" + useId().replace(/\W/g, "");
  const c = tokens.colors;
  const light = luminance(c.background) > 0.4;
  const card = tokens.look.card;
  const hand: Hand = light
    ? card === "paper"
      ? "print"
      : "flat"
    : card === "outline"
      ? "screen"
      : "glow";
  const alt = readableOn(c.background, c.accentAlt, c.text);
  const colors: Record<Tone, string> = { text: c.text, accent: c.accent, alt, muted: c.muted };
  return {
    hand,
    c,
    alt,
    good: readableOn(c.background, c.positive, alt),
    bad: readableOn(c.background, c.negative, c.accent),
    onAccent: inkOn(c.accent),
    onAlt: inkOn(alt),
    tone: (name, strength) =>
      hand === "print" ? `url(#${id}-${name}-${strength})` : colors[name] + WASH[strength],
    defs:
      hand === "print" ? (
        <defs>
          {TONES.flatMap((name) =>
            STRENGTHS.map((s) => (
              <pattern
                key={name + s}
                id={`${id}-${name}-${s}`}
                width={HATCH_GAP[s]}
                height={HATCH_GAP[s]}
                patternUnits="userSpaceOnUse"
                patternTransform={`rotate(${name === "accent" ? -45 : 45})`}
              >
                <path d={`M0 0V${HATCH_GAP[s]}`} stroke={colors[name]} strokeWidth={1.9} />
              </pattern>
            )),
          )}
        </defs>
      ) : null,
  };
}

/** A full-frame drawing surface in stage pixels. */
export function Drawing({
  stage,
  ink,
  style,
  children,
}: {
  stage: Stage;
  ink?: Ink;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <svg
      width={stage.width}
      height={stage.height}
      style={{ position: "absolute", left: 0, top: 0, overflow: "visible", ...style }}
    >
      {ink?.defs}
      {children}
    </svg>
  );
}

/** A stroke that is lit on dark looks. Light is stacked strokes: a blur filter is too slow without a GPU. */
export function Stroke({
  ink,
  d,
  color,
  width = 3,
  lit = 1,
  opacity = 1,
  dash,
  offset,
}: {
  ink: Ink;
  d: string;
  color: string;
  width?: number;
  /** How bright the light around it is, 0 to 1. */
  lit?: number;
  opacity?: number;
  dash?: string;
  /** How much of the path is still to be drawn, 0 to 1. */
  offset?: number;
}) {
  const drawn =
    offset === undefined
      ? { strokeDasharray: dash }
      : { pathLength: 1, strokeDasharray: "1 1", strokeDashoffset: offset };
  const glows = (ink.hand === "glow" || ink.hand === "screen") && lit > 0;
  return (
    <g fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round" opacity={opacity}>
      {glows && (
        <>
          <path d={d} strokeWidth={width * 5 + 8} opacity={0.09 * lit} {...drawn} />
          <path d={d} strokeWidth={width * 2.4 + 4} opacity={0.2 * lit} {...drawn} />
        </>
      )}
      <path d={d} strokeWidth={width} {...drawn} />
    </g>
  );
}

/** Light around a point: a glow on dark looks, engraved rays on paper, a soft disc on flat ones. */
export function Halo({
  ink,
  x,
  y,
  r,
  color,
  power = 1,
}: {
  ink: Ink;
  x: number;
  y: number;
  r: number;
  color: string;
  power?: number;
}) {
  if (power <= 0.01) return null;
  if (ink.hand === "print")
    return (
      <g stroke={color} strokeWidth={2.4} strokeLinecap="round" opacity={power}>
        {Array.from({ length: 24 }, (_, i) => {
          const a = (i * Math.PI) / 12;
          const [from, to] = [r * 1.12, r * (i % 2 ? 1.24 : 1.36)];
          return (
            <path
              key={i}
              d={`M${x + Math.cos(a) * from} ${y + Math.sin(a) * from}L${x + Math.cos(a) * to} ${y + Math.sin(a) * to}`}
            />
          );
        })}
      </g>
    );
  const rings = ink.hand === "flat" ? [1.28] : [1.18, 1.42, 1.75, 2.15];
  return (
    <g fill={color}>
      {rings.map((k, i) => (
        <circle
          key={k}
          cx={x}
          cy={y}
          r={r * k}
          opacity={(ink.hand === "flat" ? 0.18 : 0.16 / (i + 1)) * power}
        />
      ))}
    </g>
  );
}

/** One short piece of text inside a drawing, centred on a point. */
export function Mark({
  x,
  y,
  size,
  font,
  color,
  opacity,
  anchor = "middle",
  children,
}: {
  x: number;
  y: number;
  size: number;
  font: FontChoice;
  color: string;
  opacity?: number;
  anchor?: "start" | "middle" | "end";
  children: string;
}) {
  return (
    <text
      x={x}
      y={y + size * 0.355}
      fontSize={size}
      textAnchor={anchor}
      fill={color}
      opacity={opacity}
      style={fontCss(font)}
    >
      {children}
    </text>
  );
}

type BoxSpec = Pick<TextSpec, "role" | "size"> &
  Partial<Omit<TextSpec, "text" | "role" | "size">> & { valign?: "top" | "center" | "bottom" };
/** One piece of text, as large as its box allows. */
export function boxed(
  text: string,
  rect: Rect,
  fonts: DesignTokens["fonts"],
  { valign = "center", ...spec }: BoxSpec,
): PlacedText {
  const full: TextSpec = {
    weight: 600,
    minSize: Math.min(spec.size, 20),
    maxLines: 1,
    lineHeight: 1.2,
    keepWords: true,
    ...spec,
    text,
  };
  return stack([{ key: "t", spec: full }], rect, fonts, valign).texts.t!;
}

/** A small heading over a part, and the room left under it. */
export function headed(
  ctx: SceneContext,
  title: string | undefined,
): { texts: Record<string, PlacedText>; body: Rect } {
  const { stage, tokens } = ctx;
  const b = stage.content;
  if (!title) return { texts: {}, body: b };
  const portrait = stage.aspect === "9:16";
  const room = Math.round(b.h * (portrait ? 0.17 : 0.15));
  const placed = boxed(title, { ...b, h: room }, tokens.fonts, {
    role: "display",
    size: portrait ? 64 : 60,
    minSize: 28,
    weight: 700,
    maxLines: 2,
    lineHeight: 1.1,
    valign: "top",
    uppercase: tokens.look.uppercaseHeadlines,
    align: (ctx.seed ?? 0) % 3 === 1 ? "center" : "left",
  });
  const top = placed.rect.h + (portrait ? 36 : 28);
  return { texts: { title: placed }, body: { ...b, y: b.y + top, h: b.h - top } };
}

/** Which step is under way at a time, and how far through it is. Step -1 is before the first. */
export function playhead(times: readonly number[], ms: number, stepMs: number) {
  const step = times.findLastIndex((t) => t <= ms);
  if (step < 0) return { step, t: 0 };
  const gap = (times[step + 1] ?? Infinity) - times[step]!;
  return { step, t: Math.min(1, (ms - times[step]!) / Math.max(1, Math.min(stepMs, gap))) };
}

/** Progress inside a step between two of its fractions, on the look's easing. */
export function phase(ctx: SceneContext, t: number, from: number, to: number): number {
  const x = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return x === 0 || x === 1 ? x : lookEasing(ctx.tokens.motion)(x);
}

export const nowMs = (frame: number, ctx: SceneContext) => (frame * 1000) / ctx.fps;
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** A damped knock after something lands: 1 at the moment, gone in `ms`. */
export function knock(frame: number, ctx: SceneContext, atMs: number, ms = 380): number {
  const f = frame - msToFrames(atMs, ctx.fps);
  const length = msToFrames(ms, ctx.fps);
  return f < 0 || f > length ? 0 : (1 - f / length) ** 2;
}
/** A corner seeded per scene, so repeats of a part do not match. */
export const pick = (ctx: SceneContext, options: number, salt = 0) =>
  ((((ctx.seed ?? 0) >>> 0) + salt * 7919) % 104729) % options;
