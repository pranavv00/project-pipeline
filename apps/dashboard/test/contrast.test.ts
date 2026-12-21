// WCAG 2.2 contrast for the design tokens. https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(resolve(import.meta.dirname, "../src/ui/tokens.css"), "utf8");
const token = (name: string) => {
  const m = css.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error("missing token " + name);
  return m[1]!.trim();
};
type Rgba = [number, number, number, number];
function parse(value: string): Rgba {
  if (value.startsWith("#")) {
    const n = parseInt(value.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const m = value.match(/rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/);
  if (!m) throw new Error("unparsed colour " + value);
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
}
const over = (top: Rgba, bottom: Rgba): Rgba => [
  top[0] * top[3] + bottom[0] * (1 - top[3]),
  top[1] * top[3] + bottom[1] * (1 - top[3]),
  top[2] * top[3] + bottom[2] * (1 - top[3]),
  1,
];
const luminance = ([r, g, b]: Rgba) => {
  const c = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: Rgba, b: Rgba) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

// Every token that colours text, found in the sheet so a new one is checked without editing this.
const names = [...css.matchAll(/--([a-z0-9-]+):/g)].map((m) => m[1]!);
const textTokens = names.filter(
  (n) =>
    n === "text" ||
    (n.startsWith("text-") && !n.startsWith("text-inverse") && !/\d|xs|sm|base|md|lg|xl/.test(n)) ||
    /^(attention|working|pending|booked|done|danger|neutral)-text$/.test(n),
);
// Every surface text sits on in the main region, including the hovered-row wash.
const surfaces = ["canvas", "surface-1", "surface-2", "surface-3", "surface-4", "overlay"];
const washed = surfaces.map((s) => over(parse(token("wash")), parse(token(s))));
const tones = ["attention", "working", "pending", "booked", "done", "danger", "neutral"];

it("finds the text tokens it checks", () => {
  expect(textTokens).toEqual(
    expect.arrayContaining([
      "text-strong",
      "text",
      "text-muted",
      "text-faint",
      "attention-text",
      "neutral-text",
    ]),
  );
});
it("keeps every text token at AA on every surface, plain or washed", () => {
  for (const text of textTokens) {
    surfaces.forEach((surface, i) => {
      expect(
        ratio(parse(token(text)), parse(token(surface))),
        `${text} on ${surface}`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratio(parse(token(text)), washed[i]!),
        `${text} on washed ${surface}`,
      ).toBeGreaterThanOrEqual(4.5);
    });
  }
});
it("keeps tone text at AA on its own tint over every surface", () => {
  for (const tone of tones)
    for (const surface of surfaces) {
      const bg = over(parse(token(tone + "-bg")), parse(token(surface)));
      expect(
        ratio(parse(token(tone + "-text")), bg),
        `${tone}-text on ${tone}-bg over ${surface}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
});
it("keeps button labels at AA on solid fills", () => {
  // Muted inverse text sits only on the warm white fill, as the small line on a selected note.
  const pairs = [
    ...[
      "fill-primary",
      "fill-primary-hover",
      "fill-primary-pressed",
      "fill-danger",
      "fill-danger-hover",
    ].map((f) => ["text-inverse", f]),
    ...["fill-primary", "fill-primary-hover", "fill-primary-pressed"].map((f) => [
      "text-inverse-muted",
      f,
    ]),
  ];
  for (const [text, fill] of pairs)
    expect(
      ratio(parse(token(text!)), parse(token(fill!))),
      `${text} on ${fill}`,
    ).toBeGreaterThanOrEqual(4.5);
});
it("keeps rail text at AA on the rail, its raised rows and its search field", () => {
  const rail = parse(token("rail"));
  const backs: [string, Rgba][] = [
    ["rail", rail],
    ["rail-raised", parse(token("rail-raised"))],
    ["rail-wash", over(parse(token("rail-wash")), rail)],
    ["rail-wash-hover", over(parse(token("rail-wash-hover")), rail)],
  ];
  for (const text of ["rail-text", "rail-text-muted", "rail-selected"])
    for (const [name, bg] of backs)
      expect(ratio(parse(token(text)), bg), `${text} on ${name}`).toBeGreaterThanOrEqual(4.5);
  expect(ratio(parse(token("rail-selected-text")), parse(token("rail-selected")))).toBeGreaterThan(
    7,
  );
});
it("keeps the focus ring visible against every surface (3:1 for UI parts)", () => {
  for (const surface of [...surfaces, "rail"])
    expect(ratio(parse(token("focus")), parse(token(surface))), surface).toBeGreaterThanOrEqual(3);
});
