import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as fontkit from "fontkit";
import { describe, expect, it } from "vitest";
import { DesignTokens } from "@studio/core";
import { FONT_MANIFEST as MANIFEST } from "../src/fonts/manifest";
import { FAMILIES } from "../src/fonts/families";
import { coversDevanagari, isBundledFamily } from "../src/layout/text";
import { contrast } from "../src/remotion/ui";
import { LOOK_NAMES, loadTokens, lookTokens, TOKEN_NAMES } from "../src/tokens";

const PUBLIC = join(import.meta.dirname, "..", "public");

/** Brand token files and style looks, each worn by the demo brand. */
const ALL_TOKENS: Array<[string, DesignTokens]> = [
  ...TOKEN_NAMES.map((n): [string, DesignTokens] => [n, loadTokens(n)]),
  ...LOOK_NAMES.map((n): [string, DesignTokens] => [
    `look ${n}`,
    lookTokens(n, loadTokens("demo")),
  ]),
];

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
/**
 * What Hindi text uses: candrabindu, anusvara and visarga; the vowels; the
 * consonants; the nukta; the vowel signs; the virama; the dandas; and the
 * Devanagari digits. Rarer signs for Sanskrit, Marathi and Sindhi are left out:
 * no Hindi script line needs them, and several good faces omit them.
 */
const HINDI = [
  ...range(0x901, 0x903),
  ...range(0x905, 0x90c),
  0x90f,
  0x910,
  0x913,
  0x914,
  // The consonants, less ऩ, ऱ and ऴ (Tamil and Marathi letters Hindi does not write).
  ...range(0x915, 0x939).filter((cp) => cp !== 0x929 && cp !== 0x931 && cp !== 0x934),
  0x93c,
  ...range(0x93e, 0x944),
  0x947,
  0x948,
  0x94b,
  0x94c,
  0x94d,
  0x964,
  0x965,
  ...range(0x966, 0x96f),
];

/** Every code point a family's bundled files map, read from the files' own character maps. */
function characterSet(family: string): Set<number> {
  const set = new Set<number>();
  for (const { files } of Object.values(MANIFEST[family]!.weights)) {
    for (const { file } of files) {
      const font = fontkit.create(readFileSync(join(PUBLIC, file))) as fontkit.Font;
      for (const cp of font.characterSet) set.add(cp);
    }
  }
  return set;
}

describe("bundled fonts", () => {
  it("ships every file the manifest names, with each family's licence", () => {
    for (const { slug } of FAMILIES)
      expect(existsSync(join(PUBLIC, "fonts", slug, "LICENSE")), slug).toBe(true);
    for (const entry of Object.values(MANIFEST)) {
      for (const { files } of Object.values(entry.weights))
        for (const { file } of files) expect(existsSync(join(PUBLIC, file)), file).toBe(true);
    }
  });

  for (const [name, tokens] of ALL_TOKENS) {
    it(`${name}: every face that sets Hindi has every letter, sign and digit Hindi uses`, () => {
      const faces = new Set([
        tokens.fonts.devanagari,
        tokens.fonts.devanagariDisplay ?? tokens.fonts.devanagari,
      ]);
      for (const family of [
        tokens.fonts.display,
        tokens.fonts.body,
        tokens.fonts.serif ?? tokens.fonts.display,
      ])
        if (coversDevanagari(family)) faces.add(family);
      for (const family of faces) {
        const set = characterSet(family);
        const missing = HINDI.filter((cp) => !set.has(cp)).map((cp) => cp.toString(16));
        expect(missing, family).toEqual([]);
      }
    });

    it(`${name}: the display, body and mono faces cover Latin, digits and the rupee sign`, () => {
      for (const family of [tokens.fonts.display, tokens.fonts.body, tokens.fonts.mono]) {
        const set = characterSet(family);
        const wanted = [
          ..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789₹%.,",
        ].map((c) => c.codePointAt(0)!);
        expect(
          wanted.filter((cp) => !set.has(cp)).map((cp) => String.fromCodePoint(cp)),
          family,
        ).toEqual([]);
      }
    });
  }
});

describe("design tokens", () => {
  it("parse with DesignTokens and name only bundled fonts", () => {
    for (const [name, raw] of ALL_TOKENS) {
      const tokens = DesignTokens.parse(raw);
      for (const family of Object.values(tokens.fonts))
        expect(isBundledFamily(family), `${name} ${family}`).toBe(true);
    }
  });

  it("refuses a name with no token file or look", () => {
    expect(() => loadTokens("nope")).toThrow(/no design tokens named "nope"/);
    expect(() => lookTokens("nope", loadTokens("demo"))).toThrow(/no style look named "nope"/);
  });

  it("gives the two brands different palettes and type", () => {
    const [a, b] = [loadTokens("demo"), loadTokens("sample-hindi")];
    for (const key of ["background", "accent", "text", "captionHighlight"] as const)
      expect(a.colors[key]).not.toBe(b.colors[key]);
    expect(a.fonts.display).not.toBe(b.fonts.display);
    expect(a.fonts.body).not.toBe(b.fonts.body);
  });

  it("keeps text readable on a phone: body text 7:1, accent and captions 4.5:1 on their backgrounds", () => {
    for (const [name, tokens] of ALL_TOKENS) {
      const c = tokens.colors;
      expect(contrast(c.text, c.background), `${name} text`).toBeGreaterThanOrEqual(7);
      expect(contrast(c.text, c.surface), `${name} text on surface`).toBeGreaterThanOrEqual(7);
      expect(contrast(c.muted, c.background), `${name} muted`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.accent, c.background), `${name} accent`).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(c.captionText, c.captionBackground),
        `${name} caption`,
      ).toBeGreaterThanOrEqual(7);
      expect(
        contrast(c.captionHighlight, c.captionBackground),
        `${name} caption highlight`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
