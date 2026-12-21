import { Fragment, type CSSProperties, type ReactNode } from "react";
import { AbsoluteFill, random } from "remotion";
import { noise2D } from "@remotion/noise";
import type { DesignTokens, Language } from "@studio/core";
import { variationSettings } from "../fonts/manifest";
import { digitSlot, type FontChoice, type PlacedText } from "../layout/text";

export { enter } from "./motion";

/** Rise-and-fade used by most text. */
export function riseStyle(progress: number, distance = 40): CSSProperties {
  return {
    opacity: Math.min(1, Math.max(0, progress * 1.4)),
    transform: `translateY(${(1 - progress) * distance}px)`,
  };
}

const NUMBERISH = /[\d₹$€%]/;
export const isNumberish = (word: string) => NUMBERISH.test(word);

/** The CSS that sets a measured font exactly as it was measured. */
export function fontCss(font: FontChoice): CSSProperties {
  return {
    fontFamily: font.fallback ? `"${font.family}", "${font.fallback}"` : `"${font.family}"`,
    fontWeight: font.weight,
    fontVariationSettings: variationSettings(font.family),
    // Optical sizing would change advance widths away from the measured ones.
    fontOpticalSizing: "none",
    fontKerning: "normal",
  };
}

/** How a marked word is drawn: a highlighter stroke, a solid band, an underline or a colour. */
export interface Mark {
  test: (word: string) => boolean;
  mode: "color" | "band" | "marker" | "underline";
  /** The ink of the mark itself. */
  color: string;
  /** The colour of a marked word's text. */
  text?: string;
  /** 0 to 1: how far the stroke has been drawn. */
  progress?: number;
}

export function markStyle(mark: Mark): CSSProperties {
  const p = Math.max(0, Math.min(1, mark.progress ?? 1));
  const paint = (height: string, position: string): CSSProperties => ({
    backgroundImage: `linear-gradient(${mark.color}, ${mark.color})`,
    backgroundRepeat: "no-repeat",
    backgroundSize: `${p * 100}% ${height}`,
    backgroundPosition: `0 ${position}`,
    boxDecorationBreak: "clone",
    WebkitBoxDecorationBreak: "clone",
  });
  switch (mark.mode) {
    case "marker":
      return { ...paint("0.62em", "72%"), color: mark.text };
    case "band":
      return { ...paint("100%", "0"), color: mark.text };
    case "underline":
      return { ...paint("0.1em", "96%"), color: mark.text };
    default:
      return { color: mark.text ?? mark.color };
  }
}

/** A word with each digit in a slot the width of the widest digit, so a counting number never jitters. */
function Tabular({ text, slot }: { text: string; slot: number }) {
  return (
    <>
      {[...text].map((ch, i) =>
        /\d/.test(ch) ? (
          <span
            key={i}
            style={{ display: "inline-block", width: `${slot}em`, textAlign: "center" }}
          >
            {ch}
          </span>
        ) : (
          <Fragment key={i}>{ch}</Fragment>
        ),
      )}
    </>
  );
}

/**
 * Draws a fitted block exactly as measured: one div per line, no wrapping.
 * `wordColor` colours single words; `mark` draws a highlighter, band or
 * underline behind them.
 */
export function TextBlock({
  t,
  color,
  style,
  wordColor,
  mark,
  lines,
  reveal,
}: {
  t: PlacedText;
  color: string;
  style?: CSSProperties;
  wordColor?: (word: string) => string | undefined;
  mark?: Mark;
  /** Replaces the measured lines, for a counting number of the same width. */
  lines?: string[];
  /** Per-line progress: each line rises into view from behind its own edge. */
  reveal?: (line: number) => number;
}) {
  const align = t.spec.align ?? "left";
  const tabular = t.spec.tabular ?? false;
  const slot = tabular ? digitSlot(t.font) : 0;
  const content = (word: string) => (tabular ? <Tabular text={word} slot={slot} /> : word);
  const shown = lines ?? t.lines;
  return (
    <div
      style={{
        position: "absolute",
        left: t.rect.x,
        top: t.rect.y,
        width: t.rect.w,
        height: t.rect.h,
        ...fontCss(t.font),
        fontSize: t.fontSize,
        lineHeight: `${t.leading}px`,
        letterSpacing: t.letterSpacing ? `${t.letterSpacing}em` : undefined,
        textAlign: align,
        color,
        whiteSpace: "pre",
        ...style,
      }}
    >
      {shown.map((line, i) => {
        const p = reveal ? Math.max(0, Math.min(1, reveal(i))) : 1;
        const body =
          wordColor || mark
            ? line.split(" ").map((word, j) => {
                const marked = mark?.test(word) ?? false;
                return (
                  <Fragment key={j}>
                    {j > 0 ? " " : ""}
                    <span
                      style={{
                        color: wordColor?.(word),
                        ...(marked && mark ? markStyle(mark) : {}),
                      }}
                    >
                      {content(word)}
                    </span>
                  </Fragment>
                );
              })
            : content(line);
        return (
          <div
            key={i}
            style={{
              height: t.leading,
              ...(reveal
                ? {
                    clipPath: "inset(-0.45em -0.3em -0.16em -0.3em)",
                    opacity: Math.min(1, p * 2.5),
                  }
                : {}),
            }}
          >
            {reveal ? (
              <div
                style={{ transform: `translateY(${(1 - p) * (t.leading + t.fontSize * 0.3)}px)` }}
              >
                {body}
              </div>
            ) : (
              body
            )}
          </div>
        );
      })}
    </div>
  );
}

/** A soft, slow drift for the glow ground, from Perlin noise: deterministic per frame. */
function drift(seed: string, frame: number, amount: number) {
  return {
    x: noise2D(seed, frame / 240, 0) * amount,
    y: noise2D(seed, 0, frame / 240) * amount,
  };
}

/** The ground every scene sits on, by the look's background mode. */
export function Background({
  tokens,
  width,
  height,
  frame = 0,
}: {
  tokens: DesignTokens;
  width: number;
  height: number;
  frame?: number;
}) {
  const c = tokens.colors;
  const light = luminance(c.background) > 0.5;
  const mode = tokens.look.background;
  const portrait = height > width;
  let layer: ReactNode = null;
  if (mode === "glow") {
    const a = drift("glow-a", frame, 4);
    const b = drift("glow-b", frame, 5);
    layer = (
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(circle at ${85 + a.x}% ${8 + a.y}%, ${c.accent}${light ? "22" : "1a"} 0%, transparent 42%), radial-gradient(circle at ${b.x}% ${100 + b.y}%, ${c.accentAlt}${light ? "18" : "1f"} 0%, transparent 48%)`,
        }}
      />
    );
  } else if (mode === "grid") {
    // Chart paper: a fine grid and a heavier one every fifth line.
    const cell = Math.round(Math.min(width, height) / 27);
    layer = (
      <AbsoluteFill
        style={{
          backgroundImage: [
            `linear-gradient(${c.text}0c 1px, transparent 1px)`,
            `linear-gradient(90deg, ${c.text}0c 1px, transparent 1px)`,
            `linear-gradient(${c.text}0a 2px, transparent 2px)`,
            `linear-gradient(90deg, ${c.text}0a 2px, transparent 2px)`,
          ].join(", "),
          backgroundSize: `${cell}px ${cell}px, ${cell}px ${cell}px, ${cell * 5}px ${cell * 5}px, ${cell * 5}px ${cell * 5}px`,
          backgroundPosition: "-1px -1px",
        }}
      />
    );
  } else if (mode === "paper") {
    layer = (
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(ellipse at 50% 35%, ${light ? "#ffffff66" : `${c.text}0a`} 0%, transparent 70%), radial-gradient(ellipse at 50% 50%, transparent 55%, ${light ? "#5a46281c" : "#00000055"} 100%)`,
        }}
      />
    );
  } else if (mode === "editor") {
    // A dot grid, like a design canvas, and a faint gutter rule on the left.
    const cell = Math.round(Math.min(width, height) / 18);
    layer = (
      <>
        <AbsoluteFill
          style={{
            backgroundImage: `radial-gradient(${c.text}1c 1.6px, transparent 1.8px)`,
            backgroundSize: `${cell}px ${cell}px`,
            backgroundPosition: `${cell / 2}px ${cell / 2}px`,
          }}
        />
        <AbsoluteFill
          style={{
            backgroundImage: `linear-gradient(180deg, ${c.accentAlt}10 0%, transparent 30%, transparent 70%, ${c.background} 100%)`,
          }}
        />
      </>
    );
  } else if (mode === "ink") {
    const a = drift("ink", frame, 3);
    layer = (
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(ellipse at ${50 + a.x}% ${portrait ? -5 : -15}%, ${c.surface} 0%, transparent 65%), radial-gradient(ellipse at 50% 120%, #00000040 0%, transparent 60%)`,
        }}
      />
    );
  }
  return (
    <AbsoluteFill style={{ backgroundColor: c.background }}>
      {layer}
      {tokens.look.grain > 0 && <Grain amount={tokens.look.grain} frame={frame} light={light} />}
    </AbsoluteFill>
  );
}

/**
 * Film grain from an SVG turbulence filter, reseeded every other frame so it
 * crawls like real grain instead of sitting on the picture as a pattern.
 */
export function Grain({ amount, frame, light }: { amount: number; frame: number; light: boolean }) {
  const seed = Math.floor(random(`grain-${Math.floor(frame / 2)}`) * 1000);
  return (
    <AbsoluteFill style={{ opacity: amount, mixBlendMode: light ? "multiply" : "screen" }}>
      <svg width="100%" height="100%">
        <filter id={`grain-${seed}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={seed} />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#grain-${seed})`} />
      </svg>
    </AbsoluteFill>
  );
}

/** A card in the look's card style. */
export function Card({
  x,
  y,
  w,
  h,
  tokens,
  style,
  accentEdge,
  children,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  tokens: DesignTokens;
  style?: CSSProperties;
  /** A coloured edge: top, left or none. */
  accentEdge?: { side: "top" | "left"; color: string; size?: number };
  children?: ReactNode;
}) {
  const c = tokens.colors;
  const light = luminance(c.background) > 0.5;
  const kind = tokens.look.card;
  const radius = tokens.radius;
  const base: CSSProperties = {
    position: "absolute",
    left: x,
    top: y,
    width: w,
    height: h,
    borderRadius: radius,
    overflow: "hidden",
  };
  const skin: CSSProperties =
    kind === "outline"
      ? { border: `3px solid ${c.text}`, background: c.background }
      : kind === "paper"
        ? {
            background: c.surface,
            boxShadow: light
              ? "0 2px 0 #0000000d, 0 18px 40px -12px #3b2a1240, 0 40px 80px -40px #3b2a1230"
              : "0 30px 80px #00000080",
          }
        : kind === "flat"
          ? { background: c.surface }
          : {
              background: c.surface,
              border: `2px solid ${c.text}14`,
              boxShadow: light ? "0 24px 60px -24px #00000033" : `0 30px 90px ${c.background}`,
            };
  const edge = accentEdge?.size ?? 10;
  return (
    <div style={{ ...base, ...skin, ...style }}>
      {accentEdge && (
        <div
          style={
            accentEdge.side === "top"
              ? {
                  position: "absolute",
                  left: 0,
                  top: 0,
                  right: 0,
                  height: edge,
                  background: accentEdge.color,
                }
              : {
                  position: "absolute",
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: edge,
                  background: accentEdge.color,
                }
          }
        />
      )}
      {children}
    </div>
  );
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

/** Black or white, whichever reads better on a fill. */
export function inkOn(fill: string, dark = "#0B0B0C", light = "#FFFFFF"): string {
  return contrast(fill, dark) >= contrast(fill, light) ? dark : light;
}

/** Numbers in Indian grouping: 1,20,000. */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value);
}

export type Verdict = "false" | "misleading" | "partly_true" | "true" | "unproven";

interface Labels {
  source: string;
  tomorrow: string;
  unit: (unit: string) => string;
  example: string;
  claim: string;
  verdicts: Record<Verdict, string>;
  says: string;
  means: string;
  result: string;
}

/** The only words components write themselves. Hinglish channels read English labels. */
const ENGLISH_LABELS: Labels = {
  source: "Source",
  tomorrow: "Tomorrow",
  unit: (u) => `In ${u}`,
  example: "Example",
  claim: "The claim",
  verdicts: {
    false: "False",
    misleading: "Misleading",
    partly_true: "Partly true",
    true: "True",
    unproven: "Unproven",
  },
  says: "What it says",
  means: "What it means",
  result: "Result",
};
const LABELS: Record<Language, Labels> = {
  en: ENGLISH_LABELS,
  hinglish: ENGLISH_LABELS,
  hi: {
    source: "स्रोत",
    tomorrow: "कल",
    unit: (u) => `${u} में`,
    example: "उदाहरण",
    claim: "दावा",
    verdicts: {
      false: "ग़लत",
      misleading: "भ्रामक",
      partly_true: "आधा सच",
      true: "सही",
      unproven: "साबित नहीं",
    },
    says: "दस्तावेज़ में",
    means: "मतलब",
    result: "नतीजा",
  },
};
export const labels = (language: Language) => LABELS[language];
