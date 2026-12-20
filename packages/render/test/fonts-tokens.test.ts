import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as fontkit from "fontkit";
import { describe, expect, it } from "vitest";
import { DesignTokens } from "@studio/core";
import { FONT_MANIFEST as MANIFEST } from "../src/fonts/manifest";
import { FAMILIES } from "../src/fonts/families";
import { isBundledFamily } from "../src/layout/text";
import { contrast } from "../src/remotion/ui";
import { loadTokens, TOKEN_NAMES } from "../src/tokens";

const PUBLIC = join(import.meta.dirname, "..", "public");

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

  for (const name of TOKEN_NAMES) {
    const tokens = loadTokens(name);
    it(`${name}: the Devanagari face covers the whole Devanagari block, U+0900 to U+097F`, () => {
      const set = characterSet(tokens.fonts.devanagari);
      const missing: string[] = [];
      for (let cp = 0x900; cp <= 0x97f; cp++) if (!set.has(cp)) missing.push(cp.toString(16));
      expect(missing).toEqual([]);
    });

    it(`${name}: the display and body faces cover Latin, digits and the rupee sign`, () => {
      for (const family of [tokens.fonts.display, tokens.fonts.body]) {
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
    for (const name of TOKEN_NAMES) {
      const tokens = DesignTokens.parse(loadTokens(name));
      for (const family of Object.values(tokens.fonts))
        expect(isBundledFamily(family), `${name} ${family}`).toBe(true);
    }
  });

  it("refuses a name with no token file", () => {
    expect(() => loadTokens("nope")).toThrow(/no design tokens named "nope"/);
  });

  it("gives the two brands different palettes and type", () => {
    const [a, b] = [loadTokens("demo"), loadTokens("sample-hindi")];
    for (const key of ["background", "accent", "text", "captionHighlight"] as const)
      expect(a.colors[key]).not.toBe(b.colors[key]);
    expect(a.fonts.display).not.toBe(b.fonts.display);
    expect(a.fonts.body).not.toBe(b.fonts.body);
  });

  it("keeps text readable on a phone: body text 7:1, accent and captions 4.5:1 on their backgrounds", () => {
    for (const name of TOKEN_NAMES) {
      const c = loadTokens(name).colors;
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
