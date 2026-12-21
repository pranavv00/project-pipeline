import { expect, it } from "vitest";
import { applyLookPack, LookPack, LookPackId } from "@studio/core";
import { loadTokens, LOOK_NAMES, lookTokens } from "../src/tokens";
import { LOOK_PACKS } from "../src/looks/registry";

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
// https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
function contrast(a: string, b: string) {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light! + 0.05) / (dark! + 0.05);
}

const brand = loadTokens("demo");
it.each(LookPackId.options)("%s is a valid look that keeps the brand's handle", (id) => {
  const pack = LookPack.parse(LOOK_PACKS[id]);
  expect(pack.id).toBe(id);
  expect(applyLookPack(brand, pack).tokens).toMatchObject({
    handle: brand.handle,
    name: brand.name,
  });
});
it.each(LookPackId.options)("%s keeps body text, captions and accents readable", (id) => {
  const { colors } = applyLookPack(brand, LOOK_PACKS[id]).tokens;
  for (const ground of [colors.background, colors.surface]) {
    expect(contrast(colors.text, ground)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.muted, ground)).toBeGreaterThanOrEqual(4.5);
    // Large text and marks. https://www.w3.org/TR/WCAG22/#contrast-minimum
    expect(contrast(colors.accent, ground)).toBeGreaterThanOrEqual(3);
  }
  expect(contrast(colors.captionText, colors.captionBackground)).toBeGreaterThanOrEqual(4.5);
});
it.each(LOOK_NAMES)(
  "%s draws the same colours, type and motion in a film as in a short",
  (name) => {
    const id = LookPackId.parse(name);
    expect(applyLookPack(brand, LOOK_PACKS[id]).tokens).toEqual(lookTokens(name, brand));
  },
);
