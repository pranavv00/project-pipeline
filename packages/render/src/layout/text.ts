import type { DesignTokens } from "@studio/core";
import { FONT_MANIFEST as FONTS } from "../fonts/manifest";
import type { Rect } from "./safe-area";

/**
 * Text fitting by measurement. Widths come from the bundled fonts' own advance
 * widths (see scripts/sync-fonts.ts), so a layout computed in a Node test is the
 * layout the browser draws. Lines are broken here, not by the browser, and each
 * is drawn on its own with no wrapping, so what was measured is what is shown.
 */

export type FontRole = "display" | "body" | "mono" | "serif";

/** Devanagari, Vedic Extensions and Devanagari Extended. */
const DEVANAGARI_RANGES: Array<[number, number]> = [
  [0x900, 0x97f],
  [0x1cd0, 0x1cff],
  [0xa8e0, 0xa8ff],
];
const isDevanagariCp = (cp: number) =>
  DEVANAGARI_RANGES.some(([from, to]) => cp >= from && cp <= to);

export function hasDevanagari(text: string): boolean {
  for (const ch of text) if (isDevanagariCp(ch.codePointAt(0)!)) return true;
  return false;
}

/** Shaped Devanagari is never wider than its code points laid end to end; this covers kerning drift in Latin. */
const MEASURE_MARGIN = 1.04;

export interface FontChoice {
  family: string;
  weight: number;
  /**
   * The brand's Devanagari face. The browser takes any glyph the main face
   * lacks from it, so a Hinglish line keeps its Latin face for Latin words.
   */
  fallback?: string;
}

/** True when the family has a glyph for every Devanagari letter Hindi uses. */
export function coversDevanagari(family: string): boolean {
  const entry = FONTS[family];
  if (!entry) return false;
  const weight = Object.values(entry.weights)[0]!;
  // क, the virama, the vowel sign aa and the danda: a face with these has the script.
  return [0x915, 0x94d, 0x93e, 0x964].every((cp) => weight.advances[cp] !== undefined);
}

/**
 * The face for one role. A role face that has Devanagari keeps it for Hindi
 * too; one that does not falls back, glyph by glyph, to the brand's
 * Devanagari face (the headline Devanagari face for display and serif text).
 */
export function chooseFont(
  _text: string,
  role: FontRole,
  weight: number,
  fonts: DesignTokens["fonts"],
): FontChoice {
  const family = role === "serif" ? (fonts.serif ?? fonts.display) : fonts[role];
  const headline = role === "display" || role === "serif";
  const devanagari = coversDevanagari(family)
    ? family
    : headline
      ? (fonts.devanagariDisplay ?? fonts.devanagari)
      : fonts.devanagari;
  return { family, weight: nearestWeight(family, weight), fallback: devanagari };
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

function metricsOf(family: string, weight: number) {
  const metrics = FONTS[family]?.weights[String(nearestWeight(family, weight))];
  if (!metrics) throw new Error(`no metrics for ${family} ${weight}`);
  return metrics;
}

/** The slot a digit takes in a tabular number, in em: the face's widest digit. */
export function digitSlot(font: FontChoice): number {
  return metricsOf(font.family, font.weight).digitWidth;
}

const isDigit = (cp: number) => cp >= 0x30 && cp <= 0x39;

/**
 * Width in pixels of one run of text. A glyph the face lacks is measured in
 * the fallback face, as the browser draws it. With `tabular`, every digit takes
 * the widest digit's slot, which is how TextBlock sets tabular numbers.
 */
export function measure(
  text: string,
  font: FontChoice,
  size: number,
  letterSpacingEm = 0,
  tabular = false,
): number {
  const metrics = metricsOf(font.family, font.weight);
  const fallback = font.fallback ? metricsOf(font.fallback, font.weight) : undefined;
  let em = 0;
  let count = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (tabular && isDigit(cp)) em += metrics.digitWidth;
    else em += metrics.advances[cp] ?? fallback?.advances[cp] ?? metrics.fallback;
    count++;
  }
  return (em + letterSpacingEm * count) * size * MEASURE_MARGIN;
}

const graphemes = new Intl.Segmenter("hi", { granularity: "grapheme" });

/**
 * Greedy line breaking on spaces. A word wider than the line is broken
 * between grapheme clusters, so a Devanagari syllable is never split from its
 * vowel sign, and nothing ever runs past the box.
 */
export function wrap(
  text: string,
  font: FontChoice,
  size: number,
  width: number,
  letterSpacingEm = 0,
  tabular = false,
): string[] {
  const lines: string[] = [];
  let line = "";
  const fits = (s: string) => measure(s, font, size, letterSpacingEm, tabular) <= width;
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
    for (const { segment } of graphemes.segment(word)) {
      if (line && !fits(line + segment)) {
        lines.push(line);
        line = "";
      }
      line += segment;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Line breaks with no single word left alone on the last line, and, with
 * `balance`, lines of even length (CSS's text-wrap: balance): the narrowest
 * width that keeps the same number of lines.
 */
export function breakLines(
  text: string,
  font: FontChoice,
  size: number,
  width: number,
  options: { letterSpacing?: number; tabular?: boolean; balance?: boolean } = {},
): string[] {
  const { letterSpacing = 0, tabular = false, balance = false } = options;
  const at = (w: number) => wrap(text, font, size, w, letterSpacing, tabular);
  const lines = at(width);
  if (lines.length < 2) return lines;
  const allWords = (ls: string[]) => ls.every((l) => l.length > 0);
  if (balance) {
    let lo = width * 0.5;
    let hi = width;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid).length <= lines.length) hi = mid;
      else lo = mid;
    }
    const balanced = at(hi);
    if (balanced.length === lines.length && allWords(balanced)) return fixOrphan(balanced);
  }
  return fixOrphan(lines);

  function fixOrphan(ls: string[]): string[] {
    const last = ls.at(-1)!;
    if (ls.length < 2 || last.includes(" ")) return ls;
    const prev = ls.at(-2)!.split(" ");
    if (prev.length < 3) return ls;
    const moved = prev.pop()!;
    const candidate = `${moved} ${last}`;
    if (measure(candidate, font, size, letterSpacing, tabular) > width) return ls;
    return [...ls.slice(0, -2), prev.join(" "), candidate];
  }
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
  /** Digits set in equal slots, so a counting number does not jitter. */
  tabular?: boolean;
  /** Even line lengths. On by default for display and serif text. */
  balance?: boolean;
  /** Try smaller sizes before splitting a word across lines. */
  keepWords?: boolean;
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
  return devanagari ? Math.max(spec.lineHeight, spec.weight >= 700 ? 1.5 : 1.45) : spec.lineHeight;
}

/** Shown text after the spec's case rule. Devanagari has no case, so only Latin changes. */
export function shownText(spec: Pick<TextSpec, "text" | "uppercase">): string {
  return spec.uppercase ? spec.text.toLocaleUpperCase("en-IN") : spec.text;
}

/** The largest size from `spec.size` down to `spec.minSize` at which the text fits in `maxLines` lines of `width`. */
export function fitText(spec: TextSpec, width: number, fonts: DesignTokens["fonts"]): FittedText {
  const text = shownText(spec);
  const font = chooseFont(text, spec.role, spec.weight, fonts);
  const devanagari = hasDevanagari(text);
  const lineHeight = leadingFor(spec, devanagari);
  const letterSpacing = devanagari ? 0 : (spec.letterSpacing ?? 0);
  const tabular = spec.tabular ?? false;
  const balance = spec.balance ?? (spec.role === "display" || spec.role === "serif");
  const result = (size: number, lines: string[], overflow: boolean): FittedText => ({
    spec,
    font,
    fontSize: size,
    letterSpacing,
    leading: Math.round(size * lineHeight),
    lines,
    width: Math.max(0, ...lines.map((l) => measure(l, font, size, letterSpacing, tabular))),
    height: Math.round(size * lineHeight) * lines.length,
    overflow,
  });
  const sizes: number[] = [];
  for (let size = spec.size; size > spec.minSize; size = Math.floor(size * 0.95)) sizes.push(size);
  sizes.push(spec.minSize);
  const whole = spec.keepWords ? text.trim().replace(/\s+/g, " ") : undefined;
  for (const size of sizes) {
    const lines = wrap(text, font, size, width, letterSpacing, tabular);
    if (lines.length > spec.maxLines) continue;
    if (whole !== undefined && lines.join(" ") !== whole && size > spec.minSize) continue;
    const broken = breakLines(text, font, size, width, { letterSpacing, tabular, balance });
    // Balancing can split a word even when it fits at the full column width.
    const useBalanced =
      broken.length <= spec.maxLines && (whole === undefined || broken.join(" ") === whole);
    return result(size, useBalanced ? broken : lines, false);
  }
  const lines = wrap(text, font, spec.minSize, width, letterSpacing, tabular);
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

/** Moves placed text by an offset. */
export function shift(t: PlacedText, dx: number, dy: number): PlacedText {
  return { ...t, rect: { ...t.rect, x: t.rect.x + dx, y: t.rect.y + dy } };
}
