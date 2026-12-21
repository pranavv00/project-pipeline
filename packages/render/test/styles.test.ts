import { describe, expect, it } from "vitest";
import { COMPONENT_PROPS, RenderInput } from "@studio/core";
import { LOOK_STYLE_SPECS } from "@studio/db";
import { COVER_SAFE_9x16, coverLayout } from "../src/remotion/cover";
import { stylePreview } from "../src/samples";
import { previewCover, STYLE_PREVIEWS } from "../src/style-previews";
import { LOOK_NAMES, loadTokens, lookTokens, tokensForStyle } from "../src/tokens";
import { inside } from "../src/layout/safe-area";

const brand = loadTokens("demo");

describe("style looks", () => {
  it("has a look, a scripted preview and a seeded style for each of the five styles", () => {
    expect(LOOK_NAMES.sort()).toEqual(Object.keys(LOOK_STYLE_SPECS).sort());
    expect(Object.keys(STYLE_PREVIEWS).sort()).toEqual(LOOK_NAMES.sort());
    for (const [slug, spec] of Object.entries(LOOK_STYLE_SPECS)) expect(spec.look, slug).toBe(slug);
  });

  it("wears the brand's name and handle and nothing else of the brand", () => {
    for (const look of LOOK_NAMES) {
      const tokens = lookTokens(look, brand);
      expect(tokens.name).toBe(brand.name);
      expect(tokens.handle).toBe(brand.handle);
      expect(tokens.colors.background).not.toBe(brand.colors.background);
    }
    expect(tokensForStyle("demo", {})).toEqual(brand);
    expect(tokensForStyle("demo", { look: "paper-trail" })).toEqual(
      lookTokens("paper-trail", brand),
    );
  });

  it("gives every pair of looks a different ground, display face, palette and caption treatment", () => {
    const looks = LOOK_NAMES.map((n) => [n, lookTokens(n, brand)] as const);
    for (let i = 0; i < looks.length; i++)
      for (let j = i + 1; j < looks.length; j++) {
        const [na, a] = looks[i]!;
        const [nb, b] = looks[j]!;
        const pair = `${na} / ${nb}`;
        expect(a.look.background, pair).not.toBe(b.look.background);
        expect(a.fonts.display, pair).not.toBe(b.fonts.display);
        expect(a.colors.background, pair).not.toBe(b.colors.background);
        expect(a.colors.accent, pair).not.toBe(b.colors.accent);
        expect(`${a.captions.treatment} ${a.captions.activeWord}`, pair).not.toBe(
          `${b.captions.treatment} ${b.captions.activeWord}`,
        );
      }
  });
});

describe("style previews", () => {
  for (const [slug, spec] of Object.entries(LOOK_STYLE_SPECS)) {
    for (const language of ["en", "hi"] as const) {
      it(`${slug} ${language}: plays its own script in its look, within its components, ending on the end card`, () => {
        for (const aspect of spec.aspects) {
          const input = RenderInput.parse(stylePreview(spec, brand, aspect, language));
          expect(input.tokens).toEqual(lookTokens(slug, brand));
          expect(input.captionStyle).toBe(spec.captionStyle);
          expect(input.language).toBe(language);
          expect(input.scenes.at(-1)!.component).toBe("end_card");
          for (const scene of input.scenes) {
            expect(spec.components, `${slug} uses ${scene.component}`).toContain(scene.component);
            expect(() => COMPONENT_PROPS[scene.component].parse(scene.props)).not.toThrow();
          }
          // Long enough to judge a style, short enough for the Styles screen.
          expect(input.durationMs).toBeGreaterThan(18_000);
          expect(input.durationMs).toBeLessThan(60_000);
        }
      });

      it(`${slug} ${language}: the cover keeps its words inside the crop-safe box`, () => {
        for (const aspect of spec.aspects) {
          const input = stylePreview(spec, brand, aspect, language);
          const cover = previewCover(slug, language)!;
          const words = cover.headline.split(/\s+/).length;
          expect(words, cover.headline).toBeGreaterThanOrEqual(3);
          expect(words, cover.headline).toBeLessThanOrEqual(6);
          const { texts, box } = coverLayout({ input, ...cover });
          for (const [k, t] of Object.entries(texts)) {
            expect(t.overflow, `${k} overflows`).toBe(false);
            expect(
              inside(t.rect, aspect === "9:16" ? COVER_SAFE_9x16 : box),
              `${k} leaves the box`,
            ).toBe(true);
          }
        }
      });
    }
  }
});
