import { z } from "zod";
import { lateFrame, refuse, stepTimes, text, type Manifest } from "./shared";
import type { TimedAction } from "../cues";

export const schema = z
  .strictObject({
    title: text(60),
    unit: text(16).optional(),
    years: z.array(z.int().min(1000).max(2999)).min(2).max(16),
    series: z
      .array(
        z.strictObject({
          name: text(18),
          values: z.array(z.number().nonnegative().max(1e12)),
          highlight: z.boolean().default(false),
        }),
      )
      .min(2)
      .max(7),
    source: text(40).optional(),
    msPerYear: z.int().min(300).max(3000).default(800),
  })
  .superRefine((p, ctx) => {
    if (p.years.some((y, i) => i > 0 && y <= p.years[i - 1]!))
      refuse(ctx, "Put the years in order", ["years"]);
    if (new Set(p.series.map((s) => s.name)).size !== p.series.length)
      refuse(ctx, "Name each bar once", ["series"]);
    p.series.forEach((s, i) => {
      if (s.values.length !== p.years.length)
        refuse(ctx, `Give ${s.name} one value for each year`, ["series", i, "values"]);
    });
    if (!p.series.some((s) => s.values.some((v) => v > 0)))
      refuse(ctx, "Give the race something above zero", ["series"]);
  });
type Props = z.infer<typeof schema>;
/** When the race sets off for each year after the first. */
export const raceTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(p.years.length - 1, p.msPerYear, actions, "year", 900);
/** Each bar's place in a year, 0 for the largest. Ties keep the order given. */
export function ranksIn(p: Props, year: number): number[] {
  const order = p.series
    .map((s, i) => ({ i, v: s.values[year]! }))
    .sort((a, b) => b.v - a.v || a.i - b.i);
  return p.series.map((_, i) => order.findIndex((o) => o.i === i));
}
export const manifest: Manifest<"bar_race", Props> = {
  id: "bar_race",
  kind: "data",
  note: "Bars racing over the years and changing places. Values come from claim figures.",
  actions: ["year"],
  cues: (p, a) => raceTimes(p, a).map((atMs) => ({ name: "tick", atMs })),
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, raceTimes(p, a).at(-1)! + p.msPerYear),
  needsMs: (p, a) => raceTimes(p, a).at(-1)! + p.msPerYear + 700,
  minMs: 2600,
  maxPerChapter: 1,
};
