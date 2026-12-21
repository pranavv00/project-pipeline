import type { DesignTokens, Language } from "@studio/core";
import { labels } from "../ui";
import type { Rect, Stage } from "../../layout/safe-area";
import { fitText, place, stack, type PlacedText, type StackItem } from "../../layout/text";

/** Smallest axis or label text, by aspect. Under this it does not read on a phone. */
export const CHART_TEXT_MIN = { portrait: 28, landscape: 24 } as const;

/**
 * The parts every chart shares: a title (with the unit under it) at the top,
 * the source pinned at the bottom, and the plot rect between them.
 */
export function chartFrame(
  stage: Stage,
  tokens: DesignTokens,
  language: Language,
  head: { title: string; source?: string; unit?: string },
  reserveBottom = 0,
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
        size: portrait ? 72 : 64,
        minSize: 34,
        maxLines: portrait ? 3 : 2,
        lineHeight: 1.04,
        letterSpacing: -0.015,
        uppercase: tokens.look.uppercaseHeadlines,
      },
      width: portrait ? c.w : Math.min(c.w, 1400),
      gapAfter: 14,
    },
  ];
  // "%" is shown on each value instead.
  if (head.unit && head.unit !== "%") {
    items.push({
      key: "unit",
      spec: {
        text: labels(language).unit(head.unit),
        role: "body",
        weight: 500,
        size: portrait ? 32 : 30,
        minSize: 26,
        maxLines: 1,
        lineHeight: 1.3,
      },
    });
  }
  const top = stack(items, { ...c, h: Math.round(c.h * 0.32) }, tokens.fonts, "top");
  const texts: Record<string, PlacedText> = { ...top.texts };
  let bottom = c.y + c.h;
  if (head.source) {
    const source = fitText(
      {
        text: `${labels(language).source}: ${head.source}`,
        role: "body",
        weight: 500,
        size: portrait ? 28 : 26,
        minSize: portrait ? CHART_TEXT_MIN.portrait - 4 : 22,
        maxLines: 1,
        lineHeight: 1.3,
      },
      c.w,
      tokens.fonts,
    );
    bottom -= source.height;
    texts.source = place(source, { x: c.x, y: bottom, w: c.w, h: source.height });
    bottom -= portrait ? 36 : 24;
  }
  bottom -= reserveBottom;
  const plotTop = c.y + top.height + (portrait ? 64 : 40);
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
