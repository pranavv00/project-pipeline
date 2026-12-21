import { expect, it } from "vitest";
import { concepts } from "../../src/meaning/concepts";
// The keys of ICONS in packages/render/src/remotion/icons/data.ts (135 names), copied because core cannot import render.
const icons = new Set(
  "money salary coin rupee wallet bank card cart gift price-tag free time clock calendar hourglass alarm growth decline chart bar-chart pie target trophy medal star fire lightning rocket speed slow ai robot chip code laptop server phone app internet globe wifi cloud battery search settings gear news mail chat mic camera video play music image book learn pen bulb idea person people team family baby student doctor chef work briefcase company building factory shop home office hand handshake thumbs-up thumbs-down heart smile sad angry fear brain eye check cross question warning info lock unlock shield key flag link food coffee egg bread apple water fitness dumbbell run health pill sleep travel plane car bike train map pin mountain sun moon tree leaf india steps list compare arrow-up arrow-down arrow-right swap plus minus percent infinity limit".split(
    " ",
  ),
);
it("uses a shared icon for all 43 distinct concepts", () => {
  expect(new Set(concepts.map(([name]) => name)).size).toBe(43);
  for (const [, icon] of concepts) expect(icons.has(icon), icon).toBe(true);
});
