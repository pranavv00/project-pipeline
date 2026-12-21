import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z
  .strictObject({
    title: text(60),
    unit: text(12).optional(),
    xLabels: z.array(text(10)).min(2).max(12),
    series: z
      .array(z.strictObject({ name: text(20), values: z.array(z.number()).min(2).max(12) }))
      .min(1)
      .max(3),
    source: text(40).optional(),
    /** Marks one point of the first series with a short label, such as the month a policy began. */
    annotation: z.strictObject({ at: z.int().min(0).max(11), text: text(32) }).optional(),
  })
  .refine((chart) => chart.series.every((s) => s.values.length === chart.xLabels.length), {
    message: "every series needs one value per x label",
  })
  .refine((chart) => !chart.annotation || chart.annotation.at < chart.xLabels.length, {
    message: "annotation.at must point at one of the x labels",
    path: ["annotation", "at"],
  });
export const manifest: Manifest<"line_chart", z.infer<typeof schema>> = {
  id: "line_chart",
  kind: "data",
  note: "Shows change over time. Needs sourced figures.",
  actions: [],
  cues: () => [{ name: "ruler_slide", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
