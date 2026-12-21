import { expect } from "vitest";
import { inside } from "../src/layout/safe-area";
import { measure, type PlacedText } from "../src/layout/text";
import type { SceneContext } from "../src/remotion/component-types";

/** Assert each line fits its allocated box inside the safe area. */
export function checkTexts(
  texts: Record<string, PlacedText>,
  stage: SceneContext["stage"],
  where: string,
) {
  for (const [key, t] of Object.entries(texts)) {
    const label = `${where} ${key}`;
    expect(t.overflow, `${label} overflows`).toBe(false);
    expect(
      inside(t.rect, stage.safe),
      `${label} leaves the safe area: ${JSON.stringify(t.rect)}`,
    ).toBe(true);
    expect(t.lines.length * t.leading, `${label} is taller than its box`).toBeLessThanOrEqual(
      t.rect.h + 0.5,
    );
    for (const line of t.lines) {
      expect(
        measure(line, t.font, t.fontSize, t.letterSpacing),
        `${label} line "${line}" is wider than its box`,
      ).toBeLessThanOrEqual(t.rect.w + 0.5);
    }
  }
}

/** The box a block's ink actually covers: its lines' measured width, placed by its alignment. */
function inkBox(t: PlacedText) {
  const align = t.spec.align ?? "left";
  const w = t.width;
  const x =
    align === "left"
      ? t.rect.x
      : align === "right"
        ? t.rect.x + t.rect.w - w
        : t.rect.x + (t.rect.w - w) / 2;
  return { x, y: t.rect.y, w, h: t.lines.length * t.leading };
}

/** No two text blocks of one scene cover each other. */
export function checkNoOverlap(texts: Record<string, PlacedText>, where: string) {
  const boxes = Object.entries(texts).map(([k, t]) => [k, inkBox(t)] as const);
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const [ka, a] = boxes[i]!;
      const [kb, b] = boxes[j]!;
      const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      expect(
        overlapX > 1 && overlapY > 1,
        `${where}: "${ka}" overlaps "${kb}" ${JSON.stringify(a)} ${JSON.stringify(b)}`,
      ).toBe(false);
    }
}
