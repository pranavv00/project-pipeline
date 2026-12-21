/**
 * Builds `public/fonts` and `src/fonts/manifest.generated.json` from FAMILIES.
 *
 * - Fontsource families: copies the WOFF2 subsets and the licence out of the
 *   pinned @fontsource package.
 * - Vendored families (google/fonts): the TTF files already sit in
 *   `public/fonts/<slug>`; this checks each file's SHA-256 against the one
 *   recorded in FAMILIES and that its LICENSE is there.
 *
 * For every family and weight the manifest lists the files to load, their
 * unicode ranges, where they came from, and the advance width of every
 * character we lay out, read from the font files themselves (at the weight,
 * for a variable file). Text fitting measures with those widths, so it works
 * the same in Node tests and in the browser.
 *
 * Rerun after changing FAMILIES: pnpm --filter @studio/render fonts:sync
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as fontkit from "fontkit";
import { FAMILIES, GOOGLE_FONTS_COMMIT, SUBSETS, type FamilyEntry } from "../src/fonts/families";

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
  [0x2713, 0x2717],
  [0x900, 0x97f],
  [0x1cd0, 0x1cf9],
  [0xa8e0, 0xa8ff],
];

interface WeightEntry {
  files: Array<{ file: string; unicodeRange?: string; format: "woff2" | "truetype" }>;
  /** Advance width in em, keyed by code point. */
  advances: Record<string, number>;
  fallback: number;
  /** The widest of the ten digits, in em: the slot a counting digit is set in. */
  digitWidth: number;
}

interface FamilyManifest {
  slug: string;
  source: string;
  version: string;
  licence: string;
  axes?: Record<string, number>;
  weights: Record<string, WeightEntry>;
}

const manifest: Record<string, FamilyManifest> = {};
const outFonts = join(root, "public", "fonts");

function measureInto(entry: WeightEntry, font: fontkit.Font) {
  for (const [from, to] of MEASURED_RANGES) {
    for (let cp = from; cp <= to; cp++) {
      if (entry.advances[cp] !== undefined || !font.hasGlyphForCodePoint(cp)) continue;
      const glyph = font.glyphForCodePoint(cp);
      entry.advances[cp] = Math.round((glyph.advanceWidth / font.unitsPerEm) * 1000) / 1000;
    }
  }
}

function finish(entry: WeightEntry): WeightEntry {
  let widestCapital = 0;
  for (let cp = 0x41; cp <= 0x5a; cp++)
    widestCapital = Math.max(widestCapital, entry.advances[cp] ?? 0);
  let widestDigit = 0;
  for (let cp = 0x30; cp <= 0x39; cp++)
    widestDigit = Math.max(widestDigit, entry.advances[cp] ?? 0);
  return { ...entry, fallback: widestCapital, digitWidth: widestDigit };
}

function fontsourceFamily(family: Extract<FamilyEntry, { source: { kind: "fontsource" } }>) {
  const pkgDir = dirname(require.resolve(`${family.source.package}/package.json`));
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as {
    version: string;
  };
  const dest = join(outFonts, family.slug);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  copyFileSync(join(pkgDir, "LICENSE"), join(dest, "LICENSE"));
  const ranges = JSON.parse(readFileSync(join(pkgDir, "unicode.json"), "utf8")) as Record<
    string,
    string
  >;
  const out: FamilyManifest = {
    slug: family.slug,
    source: `${family.source.package}@${pkg.version} (npm)`,
    version: pkg.version,
    licence: family.licence,
    weights: {},
  };
  for (const weight of family.weights) {
    const entry: WeightEntry = { files: [], advances: {}, fallback: 0, digitWidth: 0 };
    for (const subset of SUBSETS) {
      const range = ranges[subset];
      if (!range) continue; // This family has no such subset.
      const file = `${family.slug}-${subset}-${weight}-normal.woff2`;
      copyFileSync(join(pkgDir, "files", file), join(dest, file));
      entry.files.push({
        file: `fonts/${family.slug}/${file}`,
        unicodeRange: range,
        format: "woff2",
      });
      measureInto(entry, fontkit.create(readFileSync(join(pkgDir, "files", file))) as fontkit.Font);
    }
    if (entry.files.length === 0) throw new Error(`${family.slug} ${weight} has no files`);
    out.weights[weight] = finish(entry);
  }
  return out;
}

function vendoredFamily(family: Extract<FamilyEntry, { source: { kind: "google-fonts" } }>) {
  const dir = join(outFonts, family.slug);
  if (!existsSync(join(dir, "LICENSE"))) throw new Error(`${family.slug} has no LICENSE`);
  const out: FamilyManifest = {
    slug: family.slug,
    source: `github.com/google/fonts/tree/${GOOGLE_FONTS_COMMIT}/${family.source.path}`,
    version: family.source.version,
    licence: family.licence,
    axes: "axes" in family ? family.axes : undefined,
    weights: {},
  };
  const files = family.source.files as Record<number, { file: string; sha256: string }>;
  for (const weight of family.weights) {
    const { file, sha256 } = files[weight]!;
    const bytes = readFileSync(join(dir, file));
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (actual !== sha256) throw new Error(`${family.slug}/${file} is not the recorded file`);
    let font = fontkit.create(bytes) as fontkit.Font;
    if (Object.keys(font.variationAxes ?? {}).length > 0)
      font = font.getVariation({ wght: weight, ...out.axes });
    const entry: WeightEntry = {
      files: [{ file: `fonts/${family.slug}/${file}`, format: "truetype" }],
      advances: {},
      fallback: 0,
      digitWidth: 0,
    };
    measureInto(entry, font);
    out.weights[weight] = finish(entry);
  }
  return out;
}

for (const family of FAMILIES as readonly FamilyEntry[]) {
  manifest[family.family] =
    family.source.kind === "fontsource"
      ? fontsourceFamily(family as Extract<FamilyEntry, { source: { kind: "fontsource" } }>)
      : vendoredFamily(family as Extract<FamilyEntry, { source: { kind: "google-fonts" } }>);
}

writeFileSync(
  join(root, "src", "fonts", "manifest.generated.json"),
  JSON.stringify(manifest) + "\n",
);
console.log(
  `wrote ${FAMILIES.length} families to public/fonts and src/fonts/manifest.generated.json`,
);
