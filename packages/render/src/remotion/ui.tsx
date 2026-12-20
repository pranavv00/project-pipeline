import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Easing, interpolate } from "remotion";
import type { DesignTokens, Language, SceneTransition } from "@studio/core";
import type { PlacedText } from "../layout/text";

/**
 * Entry progress from 0 to 1 for the `index`-th element, using the brand's
 * easing, duration and stagger. A pure function of the frame, so any frame
 * renders on its own.
 */
export function enter(
  frame: number,
  fps: number,
  motion: DesignTokens["motion"],
  index = 0,
  delayMs = 0,
): number {
  const start = ((delayMs + index * motion.staggerMs) / 1000) * fps;
  const length = Math.max(1, (motion.enterMs / 1000) * fps);
  const [x1, y1, x2, y2] = motion.easing;
  return interpolate(frame, [start, start + length], [0, 1], {
    easing: Easing.bezier(x1, y1, x2, y2),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

/** Rise-and-fade used by most text. */
export function riseStyle(progress: number, distance = 40): CSSProperties {
  return {
    opacity: Math.min(1, Math.max(0, progress * 1.4)),
    transform: `translateY(${(1 - progress) * distance}px)`,
  };
}

const NUMBERISH = /[\d₹$€%]/;
export const isNumberish = (word: string) => NUMBERISH.test(word);

/**
 * Draws a fitted block exactly as measured: one div per line, no wrapping.
 * `wordColor` can colour single words (numbers in a headline, for instance).
 */
export function TextBlock({
  t,
  color,
  style,
  wordColor,
}: {
  t: PlacedText;
  color: string;
  style?: CSSProperties;
  wordColor?: (word: string) => string | undefined;
}) {
  const align = t.spec.align ?? "left";
  return (
    <div
      style={{
        position: "absolute",
        left: t.rect.x,
        top: t.rect.y,
        width: t.rect.w,
        height: t.rect.h,
        fontFamily: t.font.fallback
          ? `"${t.font.family}", "${t.font.fallback}"`
          : `"${t.font.family}"`,
        fontWeight: t.font.weight,
        fontSize: t.fontSize,
        lineHeight: `${t.leading}px`,
        letterSpacing: t.letterSpacing ? `${t.letterSpacing}em` : undefined,
        fontVariantNumeric: t.spec.tabular ? "tabular-nums" : undefined,
        textAlign: align,
        color,
        whiteSpace: "pre",
        ...style,
      }}
    >
      {t.lines.map((line, i) => (
        <div key={i} style={{ height: t.leading }}>
          {wordColor
            ? line.split(" ").map((word, j) => (
                <span key={j} style={{ color: wordColor(word) }}>
                  {j > 0 ? " " : ""}
                  {word}
                </span>
              ))
            : line}
        </div>
      ))}
    </div>
  );
}

/** The brand background every scene enters over. */
export function Background({
  tokens,
  width,
  height,
}: {
  tokens: DesignTokens;
  width: number;
  height: number;
}) {
  const c = tokens.colors;
  const light = luminance(c.background) > 0.5;
  const grid = Math.round(Math.min(width, height) / 12);
  return (
    <AbsoluteFill style={{ backgroundColor: c.background }}>
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(circle at 85% 8%, ${c.accent}${light ? "26" : "1f"} 0%, transparent 45%), radial-gradient(circle at 0% 100%, ${c.accentAlt}${light ? "1c" : "24"} 0%, transparent 50%)`,
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(${c.text}0a 1px, transparent 1px), linear-gradient(90deg, ${c.text}0a 1px, transparent 1px)`,
          backgroundSize: `${grid}px ${grid}px`,
        }}
      />
    </AbsoluteFill>
  );
}

/** How a scene arrives over the background. Scenes never overlap, so this only animates the incoming one. */
export function Transition({
  kind,
  progress,
  width,
  children,
}: {
  kind: SceneTransition;
  progress: number;
  width: number;
  children: ReactNode;
}) {
  const style: CSSProperties =
    kind === "fade"
      ? { opacity: progress }
      : kind === "slide"
        ? {
            transform: `translateX(${(1 - progress) * width * 0.12}px)`,
            opacity: Math.min(1, progress * 2),
          }
        : kind === "wipe"
          ? { clipPath: `inset(0 ${(1 - progress) * 100}% 0 0)` }
          : {};
  return <AbsoluteFill style={style}>{children}</AbsoluteFill>;
}

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The accent when it reads on the surface, otherwise the text colour. */
export function readableOn(background: string, preferred: string, fallback: string): string {
  return contrast(background, preferred) >= 3 ? preferred : fallback;
}

/** Numbers in Indian grouping: 1,20,000. */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value);
}

/** The only words components write themselves. Hinglish channels read English labels. */
const LABELS: Record<
  Language,
  { source: string; tomorrow: string; unit: (unit: string) => string }
> = {
  en: { source: "Source", tomorrow: "Tomorrow", unit: (u) => `In ${u}` },
  hinglish: { source: "Source", tomorrow: "Tomorrow", unit: (u) => `In ${u}` },
  hi: { source: "स्रोत", tomorrow: "कल", unit: (u) => `${u} में` },
};
export const labels = (language: Language) => LABELS[language];
