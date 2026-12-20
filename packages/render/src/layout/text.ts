import type { DesignTokens } from "@studio/core";
import { FONT_MANIFEST as FONTS } from "../fonts/manifest";
import type { Rect } from "./safe-area";

/**
 * Text fitting by measurement. Widths come from the bundled fonts' own advance
 * widths (see scripts/sync-fonts.ts), so a layout computed in a Node test is the
 * layout the browser draws. Lines are broken here, not by the browser, and each
 * is drawn on its own with no wrapping, so what was measured is what is shown.
 */

export type FontRole = "display" | "body" | "mono";

/** Devanagari, Vedic Extensions and Devanagari Extended. */
const DEVANAGARI_RANGES: Array<[number, number]> = [
  [0x900, 0x97f],
  [0x1cd0, 0x1cff],
  [0xa8e0, 0xa8ff],
];
export function hasDevanagari(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (DEVANAGARI_RANGES.some(([from, to]) => cp >= from && cp <= to)) return true;
  }
  return false;
}

/** Shaped Devanagari is never wider than its code points laid end to end; this covers kerning drift in Latin. */
const MEASURE_MARGIN = 1.04;

export interface FontChoice {
  family: string;
  weight: number;
  /** The brand's Devanagari face, for stray Devanagari inside a Latin run (a string in a code block). */
  fallback?: string;
}

/** Any text with Devanagari in it is set in the brand's Devanagari face. */
export function chooseFont(
  text: string,
  role: FontRole,
  weight: number,
  fonts: DesignTokens["fonts"],
): FontChoice {
  const family = hasDevanagari(text) ? fonts.devanagari : fonts[role];
  return { family, weight: nearestWeight(family, weight), fallback: fonts.devanagari };
}

export function nearestWeight(family: string, wanted: number): number {
  const entry = FONTS[family];
  if (!entry) throw new Error(`font family "${family}" is not bundled. See src/fonts/families.ts`);
  const weights = Object.keys(entry.weights).map(Number);
  return weights.reduce((best, w) => (Math.abs(w - wanted) < Math.abs(best - wanted) ? w : best));
}

export function isBundledFamily(family: string): boolean {
  return FONTS[family] !== undefined;
}

/** Width in pixels of one run of text. */
export function measure(text: string, font: FontChoice, size: number, letterSpacingEm = 0): number {
  const metrics = FONTS[font.family]?.weights[String(font.weight)];
  if (!metrics) throw new Error(`no metrics for ${font.family} ${font.weight}`);
  let em = 0;
  let count = 0;
  for (const ch of text) {
    em += metrics.advances[ch.codePointAt(0)!] ?? metrics.fallback;
    count++;
  }
  return (em + letterSpacingEm * count) * size * MEASURE_MARGIN;
}

/**
 * Greedy line breaking on spaces. A word wider than the line is broken
 * between characters, so nothing ever runs past the box.
 */
export function wrap(
  text: string,
  font: FontChoice,
  size: number,
  width: number,
  letterSpacingEm = 0,
): string[] {
  const lines: string[] = [];
  let line = "";
  const fits = (s: string) => measure(s, font, size, letterSpacingEm) <= width;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (fits(candidate)) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    if (fits(word)) {
      line = word;
      continue;
    }
    for (const ch of word) {
      if (line && !fits(line + ch)) {
        lines.push(line);
        line = "";
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export interface TextSpec {
  text: string;
  role: FontRole;
  weight: number;
  /** The size to use when there is room, in pixels. */
  size: number;
  /** Smaller than this and it no longer reads on a phone. */
  minSize: number;
  maxLines: number;
  lineHeight: number;
  letterSpacing?: number;
  uppercase?: boolean;
  align?: "left" | "center" | "right";
  tabular?: boolean;
}

export interface FittedText {
  spec: TextSpec;
  font: FontChoice;
  fontSize: number;
  /** In em. Zero for Devanagari, where spacing letters apart breaks the headline bar. */
  letterSpacing: number;
  /** Line height in pixels. */
  leading: number;
  lines: string[];
  /** The widest line, measured. */
  width: number;
  height: number;
  /** True when even the minimum size breaks the line limit. Tests make sure no allowed input gets here. */
  overflow: boolean;
}

export interface PlacedText extends FittedText {
  rect: Rect;
}

/** Devanagari matras reach above and below the Latin line, so its lines need more room. */
function leadingFor(spec: TextSpec, devanagari: boolean): number {
  return devanagari ? Math.max(spec.lineHeight, 1.45) : spec.lineHeight;
}

/** The largest size from `spec.size` down to `spec.minSize` at which the text fits in `maxLines` lines of `width`. */
export function fitText(spec: TextSpec, width: number, fonts: DesignTokens["fonts"]): FittedText {
  const text = spec.uppercase ? spec.text.toLocaleUpperCase("en-IN") : spec.text;
  const font = chooseFont(text, spec.role, spec.weight, fonts);
  const devanagari = hasDevanagari(text);
  const lineHeight = leadingFor(spec, devanagari);
  const letterSpacing = devanagari ? 0 : (spec.letterSpacing ?? 0);
  const result = (size: number, lines: string[], overflow: boolean): FittedText => ({
    spec,
    font,
    fontSize: size,
    letterSpacing,
    leading: Math.round(size * lineHeight),
    lines,
    width: Math.max(0, ...lines.map((l) => measure(l, font, size, letterSpacing))),
    height: Math.round(size * lineHeight) * lines.length,
    overflow,
  });
  const sizes: number[] = [];
  for (let size = spec.size; size > spec.minSize; size = Math.floor(size * 0.95)) sizes.push(size);
  sizes.push(spec.minSize);
  for (const size of sizes) {
    const lines = wrap(text, font, size, width, letterSpacing);
    if (lines.length <= spec.maxLines) return result(size, lines, false);
  }
  const lines = wrap(text, font, spec.minSize, width, letterSpacing);
  return result(spec.minSize, lines, true);
}

export function place(fitted: FittedText, rect: Rect): PlacedText {
  return { ...fitted, rect };
}

export interface StackItem {
  key: string;
  spec: TextSpec;
  /** Space after this item. */
  gapAfter?: number;
  /** Narrower than the column, aligned by `spec.align`. */
  width?: number;
}

/**
 * Fits a column of text blocks into a rect. When the column is too tall,
 * every block's size shrinks by the same step until it fits, so the
 * hierarchy between them holds.
 */
export function stack(
  items: StackItem[],
  rect: Rect,
  fonts: DesignTokens["fonts"],
  valign: "top" | "center" | "bottom" = "center",
): { texts: Record<string, PlacedText>; height: number; overflow: boolean } {
  let scale = 1;
  for (;;) {
    const fitted = items.map((item) => {
      const spec = {
        ...item.spec,
        size: Math.max(item.spec.minSize, Math.round(item.spec.size * scale)),
      };
      return { item, fit: fitText(spec, item.width ?? rect.w, fonts) };
    });
    const gap = (item: StackItem) => Math.round((item.gapAfter ?? 0) * scale);
    const height = fitted.reduce(
      (sum, f, i) => sum + f.fit.height + (i < fitted.length - 1 ? gap(f.item) : 0),
      0,
    );
    const atFloor = fitted.every((f) => f.fit.fontSize <= f.item.spec.minSize);
    if (height <= rect.h || atFloor) {
      let y =
        valign === "top"
          ? rect.y
          : valign === "bottom"
            ? rect.y + rect.h - height
            : rect.y + (rect.h - height) / 2;
      y = Math.max(rect.y, Math.floor(y));
      // At the size floor and still too tall: every block reports it, so a test catches the input.
      const tooTall = height > rect.h;
      const texts: Record<string, PlacedText> = {};
      for (const { item, fit } of fitted) {
        const w = item.width ?? rect.w;
        const align = item.spec.align ?? "left";
        const x =
          align === "left"
            ? rect.x
            : align === "right"
              ? rect.x + rect.w - w
              : rect.x + (rect.w - w) / 2;
        texts[item.key] = place(
          { ...fit, overflow: fit.overflow || tooTall },
          { x, y, w, h: fit.height },
        );
        y += fit.height + gap(item);
      }
      return {
        texts,
        height,
        overflow: tooTall || fitted.some((f) => f.fit.overflow),
      };
    }
    scale *= 0.94;
  }
}
