import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  title: text(60),
  unit: text(12).optional(),
  bars: z
    .array(
      z.strictObject({
        label: text(18),
        value: z.number(),
        highlight: z.boolean().default(false),
      }),
    )
    .min(2)
    .max(6)
    .refine(
      (bars) => new Set(bars.map((bar) => bar.label.toLowerCase())).size === bars.length,
      "every bar needs its own label",
    )
    // All zero leaves nothing to scale the bars against.
    .refine((bars) => bars.some((bar) => bar.value !== 0), "at least one bar must be non-zero"),
  source: text(40).optional(),
  /** A short call-out drawn beside the highlighted bar: what the outlier means. */
  note: text(40).optional(),
});
export const manifest: Manifest<"bar_chart", z.infer<typeof schema>> = {
  id: "bar_chart",
  kind: "data",
  note: "Compares 2 to 6 values. Needs sourced figures.",
  actions: [],
  cues: () => [{ name: "counter_roll", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
