import type { DesignTokens, Language } from "@studio/core";
import { labels } from "../ui";
import type { Rect, Stage } from "../../layout/safe-area";
import { fitText, place, stack, type PlacedText, type StackItem } from "../../layout/text";

/**
 * The parts every chart shares: a title (with the unit under it) at the top,
 * the source at the bottom, and the plot rect between them.
 */
export function chartFrame(
  stage: Stage,
  tokens: DesignTokens,
  language: Language,
  head: { title: string; source?: string; unit?: string },
): { texts: Record<string, PlacedText>; plot: Rect } {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const items: StackItem[] = [
    {
      key: "title",
      spec: {
        text: head.title,
        role: "display",
        weight: 800,
        size: portrait ? 68 : 60,
        minSize: 38,
        maxLines: 2,
        lineHeight: 1.06,
      },
      gapAfter: 12,
    },
  ];
  // "%" is shown on each value instead.
  if (head.unit && head.unit !== "%") {
    items.push({
      key: "unit",
      spec: {
        text: labels(language).unit(head.unit),
        role: "body",
        weight: 400,
        size: 30,
        minSize: 24,
        maxLines: 1,
        lineHeight: 1.3,
      },
    });
  }
  const top = stack(items, { ...c, h: Math.round(c.h * 0.3) }, tokens.fonts, "top");
  const texts: Record<string, PlacedText> = { ...top.texts };
  let bottom = c.y + c.h;
  if (head.source) {
    const source = fitText(
      {
        text: `${labels(language).source}: ${head.source}`,
        role: "body",
        weight: 400,
        size: portrait ? 28 : 26,
        minSize: 20,
        maxLines: 1,
        lineHeight: 1.3,
      },
      c.w,
      tokens.fonts,
    );
    bottom -= source.height;
    texts.source = place(source, { x: c.x, y: bottom, w: c.w, h: source.height });
    bottom -= 28;
  }
  const plotTop = c.y + top.height + (portrait ? 56 : 44);
  return { texts, plot: { x: c.x, y: plotTop, w: c.w, h: bottom - plotTop } };
}

/** Round axis steps: 1, 2, 2.5 or 5 times a power of ten. */
export function niceTicks(min: number, max: number, count: number): number[] {
  const lo = Math.min(0, min);
  const hi = max === lo ? lo + 1 : max;
  const raw = (hi - lo) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw)!;
  const ticks: number[] = [];
  for (let t = Math.floor(lo / step) * step; t < hi + step * 0.999; t += step)
    ticks.push(Number(t.toFixed(10)));
  return ticks;
}
