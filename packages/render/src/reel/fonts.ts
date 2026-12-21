import type { CSSProperties } from "react";
import type { DesignTokens } from "@studio/core";
import { chooseFont, measure, nearestWeight, wrap, type FontChoice } from "../layout/text";
import { fontCss } from "../remotion/ui";

/**
 * Bundled font substitutions for the kinoedits `minimal` and `editorial` recipes.
 * Every target family lives in `packages/render/src/fonts/families.ts` (OFL-1.1)
 * and is already bundled in `public/fonts` — nothing is fetched from a CDN.
 *
 * Recipe family           -> Bundled substitute    (note)
 * Inter Tight (300/400/800) -> Inter (400/800)      (300 not bundled; nearest is 400)
 * Instrument Serif Italic -> Newsreader (400)       (no italic file bundled; CSS oblique)
 * Figtree (500/600)       -> Poppins (500/600)      (exact weights; humanist geometric sans)
 * Geist Mono (500)        -> JetBrains Mono (500)   (exact weight)
 * Caveat (700)            -> Bricolage Grotesque 800 (no script face bundled)
 * Anton (400/caps)        -> Teko (700)             (tall condensed display)
 */
export const REEL_FONT_SUBSTITUTIONS = {
  "Inter Tight": { bundled: "Inter", note: "weights 400/800; weight 300 snaps to bundled 400" },
  "Instrument Serif Italic": {
    bundled: "Newsreader",
    note: "weight 400 with CSS font-style: italic (no italic TTF bundled)",
  },
  Figtree: { bundled: "Poppins", note: "exact weights 500 and 600" },
  "Geist Mono": { bundled: "JetBrains Mono", note: "exact weight 500" },
  Caveat: {
    bundled: "Bricolage Grotesque",
    note: "weight 800; no handwritten/script face is bundled",
  },
  Anton: { bundled: "Teko", note: "weight 700; tall condensed display" },
} as const;

export const REEL_FONTS: DesignTokens["fonts"] = {
  display: "Inter",
  body: "Poppins",
  mono: "JetBrains Mono",
  serif: "Newsreader",
  devanagari: "Noto Sans Devanagari",
  devanagariDisplay: "Anek Devanagari",
};

export type ReelFontKey = "sans" | "serifItalic" | "lead" | "mono" | "hand" | "condensed";

/** Returns a measured `FontChoice` using a bundled family only. */
export function reelFont(key: ReelFontKey, weight: number): FontChoice {
  switch (key) {
    case "sans":
      return {
        family: "Inter",
        weight: nearestWeight("Inter", weight),
        fallback: REEL_FONTS.devanagari,
      };
    case "serifItalic":
      return chooseFont("", "serif", weight, REEL_FONTS);
    case "lead":
      return {
        family: "Poppins",
        weight: nearestWeight("Poppins", weight),
        fallback: REEL_FONTS.devanagari,
      };
    case "mono":
      return {
        family: "JetBrains Mono",
        weight: nearestWeight("JetBrains Mono", weight),
        fallback: REEL_FONTS.devanagari,
      };
    case "hand":
      return {
        family: "Bricolage Grotesque",
        weight: nearestWeight("Bricolage Grotesque", weight),
        fallback: REEL_FONTS.devanagariDisplay,
      };
    case "condensed":
      return {
        family: "Teko",
        weight: nearestWeight("Teko", weight),
        fallback: REEL_FONTS.devanagariDisplay,
      };
  }
}

/** CSS properties matching the measured font choice (plus italic slant for editorial serif). */
export function reelFontCss(key: ReelFontKey, weight: number): CSSProperties {
  const font = reelFont(key, weight);
  return {
    ...fontCss(font),
    ...(key === "serifItalic" ? { fontStyle: "italic" } : {}),
  };
}

/**
 * Extra advance margin for synthesized italic glyphs, which slant slightly
 * beyond upright advance widths. Kept conservative so words never collide.
 */
const SYNTHETIC_ITALIC_MARGIN = 1.08;

/** Measures text width in pixels from bundled font advance widths (no character counting). */
export function measureReelText(
  text: string,
  key: ReelFontKey,
  weight: number,
  size: number,
  letterSpacingEm = 0,
): number {
  const base = measure(text, reelFont(key, weight), size, letterSpacingEm);
  return key === "serifItalic" ? base * SYNTHETIC_ITALIC_MARGIN : base;
}

/** Finds the largest font size from `sizes` (descending) at which `text` fits in `maxWidth` px. */
export function fitSingleLine(
  text: string,
  key: ReelFontKey,
  weight: number,
  maxWidth: number,
  maxSize: number,
  minSize: number,
  letterSpacingEm = 0,
): number {
  let size = maxSize;
  while (size > minSize) {
    if (measureReelText(text, key, weight, size, letterSpacingEm) <= maxWidth) return size;
    size = Math.max(minSize, Math.floor(size * 0.94));
  }
  return minSize;
}

/**
 * Breaks `text` into measured lines at the largest size that keeps every word
 * whole within `maxLines` lines of `width`. Draw each line on its own with no
 * browser wrapping, so what was measured is what is shown. Below `minSize` it
 * splits words rather than let one leave the box.
 */
export function fitBlock(
  text: string,
  key: ReelFontKey,
  weight: number,
  box: { width: number; maxLines: number; maxSize: number; minSize: number },
  letterSpacingEm = 0,
): { lines: string[]; size: number } {
  const whole = text.trim().replace(/\s+/g, " ");
  const width = key === "serifItalic" ? box.width / SYNTHETIC_ITALIC_MARGIN : box.width;
  const at = (size: number) => wrap(whole, reelFont(key, weight), size, width, letterSpacingEm);
  for (let size = box.maxSize; size > box.minSize; size = Math.floor(size * 0.94)) {
    const lines = at(size);
    if (lines.length <= box.maxLines && lines.join(" ") === whole) return { lines, size };
  }
  return { lines: at(box.minSize), size: box.minSize };
}
