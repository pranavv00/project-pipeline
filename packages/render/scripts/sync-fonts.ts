/**
 * Copies the bundled fonts out of their @fontsource packages into `public/fonts`,
 * keeps each family's licence, and writes `src/fonts/manifest.generated.json`:
 * the files to load per family and weight, their unicode ranges, and the
 * advance width of every character we lay out, read from the font files
 * themselves. Text fitting measures with those widths, so it works the same
 * in Node tests and in the browser.
 *
 * Rerun after changing FAMILIES: pnpm --filter @studio/render fonts:sync
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as fontkit from "fontkit";
import { FAMILIES, SUBSETS } from "../src/fonts/families";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

/** Characters we measure. Anything else falls back to the family's widest capital. */
const MEASURED_RANGES: Array<[number, number]> = [
  [0x20, 0x7e],
  [0xa0, 0xff],
  [0x2010, 0x203a],
  [0x20a0, 0x20c0],
  [0x2190, 0x2193],
  [0x2212, 0x2212],
  [0x900, 0x97f],
  [0x1cd0, 0x1cf9],
  [0xa8e0, 0xa8ff],
];

interface WeightEntry {
  files: Array<{ file: string; unicodeRange: string }>;
  /** Advance width in em, keyed by code point. */
  advances: Record<string, number>;
  fallback: number;
}

const manifest: Record<string, { slug: string; weights: Record<string, WeightEntry> }> = {};
const outFonts = join(root, "public", "fonts");
rmSync(outFonts, { recursive: true, force: true });

for (const family of FAMILIES) {
  const pkgDir = dirname(require.resolve(`@fontsource/${family.slug}/package.json`));
  const dest = join(outFonts, family.slug);
  mkdirSync(dest, { recursive: true });
  copyFileSync(join(pkgDir, "LICENSE"), join(dest, "LICENSE"));
  manifest[family.family] = { slug: family.slug, weights: {} };

  const ranges = JSON.parse(readFileSync(join(pkgDir, "unicode.json"), "utf8")) as Record<
    string,
    string
  >;
  for (const weight of family.weights) {
    const entry: WeightEntry = { files: [], advances: {}, fallback: 0 };
    for (const subset of SUBSETS) {
      const range = ranges[subset];
      if (!range) continue; // This family has no such subset.
      const file = `${family.slug}-${subset}-${weight}-normal.woff2`;
      copyFileSync(join(pkgDir, "files", file), join(dest, file));
      entry.files.push({ file: `fonts/${family.slug}/${file}`, unicodeRange: range });

      const font = fontkit.create(readFileSync(join(pkgDir, "files", file))) as fontkit.Font;
      for (const [from, to] of MEASURED_RANGES) {
        for (let cp = from; cp <= to; cp++) {
          if (entry.advances[cp] !== undefined || !font.hasGlyphForCodePoint(cp)) continue;
          const glyph = font.glyphForCodePoint(cp);
          entry.advances[cp] = Math.round((glyph.advanceWidth / font.unitsPerEm) * 1000) / 1000;
        }
      }
    }
    if (entry.files.length === 0) throw new Error(`${family.slug} ${weight} has no files`);
    let widestCapital = 0;
    for (let cp = 0x41; cp <= 0x5a; cp++)
      widestCapital = Math.max(widestCapital, entry.advances[cp] ?? 0);
    entry.fallback = widestCapital;
    manifest[family.family]!.weights[weight] = entry;
  }
}

writeFileSync(
  join(root, "src", "fonts", "manifest.generated.json"),
  JSON.stringify(manifest) + "\n",
);
console.log(
  `wrote ${FAMILIES.length} families to public/fonts and src/fonts/manifest.generated.json`,
);
