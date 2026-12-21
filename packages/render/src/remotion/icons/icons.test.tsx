import { createRequire } from "node:module";
import { getBoundingBox } from "@remotion/paths";
import type { ReactElement } from "react";
import { expect, it } from "vitest";
import { Icon, ICONS, CONCEPT_ICONS, iconForConcept, type IconName } from "./index";

// react-dom is installed without its optional declaration package.
// https://react.dev/reference/react-dom/server/renderToStaticMarkup
const { renderToStaticMarkup } = createRequire(import.meta.url)("react-dom/server") as {
  renderToStaticMarkup: (element: ReactElement) => string;
};

const names = Object.keys(ICONS) as IconName[];

it("keeps 135 drawings and all six alternate names", () => {
  expect(new Set(names).size).toBe(141);
  expect(new Set(Object.values(ICONS)).size).toBe(135);
  expect(ICONS.balance).toBe(ICONS.compare);
  expect(ICONS.location).toBe(ICONS.pin);
  expect(ICONS.ok).toBe(ICONS.check);
  expect(ICONS.wrong).toBe(ICONS.cross);
  expect(ICONS["money-hand"]).toBe(ICONS.salary);
  expect(ICONS["brain-power"]).toBe(ICONS.brain);
});

it("resolves all kit concepts and leaves unassigned words alone", () => {
  expect(Object.keys(CONCEPT_ICONS)).toHaveLength(43);
  for (const [concept, name] of Object.entries(CONCEPT_ICONS)) {
    expect(iconForConcept(concept)).toBe(name);
    expect(names).toContain(name);
  }
  expect(iconForConcept("time")).toBe("clock");
  expect(iconForConcept("data")).toBe("bar-chart");
  expect(iconForConcept("work")).toBe("briefcase");
  for (const unknown of ["", "constructor", "__proto__", "unassigned", "coin"]) {
    expect(iconForConcept(unknown)).toBeUndefined();
  }
});

// Measure the actual SVG curves, including the outline of every rounded rectangle.
// https://www.remotion.dev/docs/paths/get-bounding-box
it.each(names)("%s is centred, nonempty and inset on the kit grid", (name) => {
  const { paths, viewBox } = ICONS[name];
  expect(viewBox).toBe("0 0 24 24");
  expect(paths.length).toBeGreaterThan(0);
  const bounds = paths.map((path) => getBoundingBox(path));
  for (const box of bounds) {
    expect(box.width + box.height).toBeGreaterThan(0);
    expect(Math.min(box.x1, box.y1)).toBeGreaterThanOrEqual(1.99);
    expect(Math.max(box.x2, box.y2)).toBeLessThanOrEqual(22.01);
  }
  const left = Math.min(...bounds.map((box) => box.x1));
  const right = Math.max(...bounds.map((box) => box.x2));
  const top = Math.min(...bounds.map((box) => box.y1));
  const bottom = Math.max(...bounds.map((box) => box.y2));
  expect(Math.abs((left + right) / 2 - 12)).toBeLessThanOrEqual(1.01);
  expect(Math.abs((top + bottom) / 2 - 12)).toBeLessThanOrEqual(1.01);
});

it.each([[24, 2], [60, 2.5], [90, 3]])("fits the painted paths at %i px with stroke %f", (size, stroke) => {
  for (const name of names) {
    const svg = renderToStaticMarkup(
      <Icon name={name} size={size} color="#135" strokeWidth={stroke === 2 ? undefined : stroke} />,
    );
    expect(svg).toContain(`width="${size}" height="${size}" viewBox="0 0 24 24"`);
    expect(svg).toContain(`fill="none" stroke="#135" stroke-width="${stroke}"`);
    expect(svg).toContain('stroke-linecap="round" stroke-linejoin="round"');
    const paths = Array.from(svg.matchAll(/<path d="([^"]+)"/g), (match) => match[1]!);
    expect(paths).toEqual(ICONS[name].paths);
    for (const path of paths) {
      const { x1, x2, y1, y2 } = getBoundingBox(path);
      const scale = size / 24;
      expect((Math.min(x1, y1) - stroke / 2) * scale, name).toBeGreaterThan(0);
      expect((Math.max(x2, y2) + stroke / 2) * scale, name).toBeLessThan(size);
    }
  }
});

it("reveals strokes from the trigger frame and settles to the static drawing", () => {
  const at = (frame: number) =>
    renderToStaticMarkup(<Icon name="clock" drawOn={{ frame, durationFrames: 12 }} />);
  expect(at(-1)).not.toContain("<path");
  expect(at(0)).not.toContain("<path");
  expect(at(6)).toContain('stroke-dashoffset="0.5"');
  expect(at(12)).toBe(renderToStaticMarkup(<Icon name="clock" />));
  expect(at(20)).toBe(at(12));
});
