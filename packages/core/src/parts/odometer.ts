import { z } from "zod";
import { lateFrame, refuse, text, type Manifest } from "./shared";
import type { TimedAction } from "../cues";

export const schema = z
  .strictObject({
    label: text(60),
    value: z.number().nonnegative(),
    decimals: z.int().min(0).max(3).default(0),
    prefix: text(3).optional(),
    unit: text(20).optional(),
    grouping: z.enum(["indian", "western", "none"]).default("western"),
    spinMs: z.int().min(800).max(6000).default(1600),
  })
  .superRefine((p, ctx) => {
    if (Number(p.value.toFixed(p.decimals)) !== p.value)
      refuse(ctx, `Give decimals enough places to show ${p.value} exactly`, ["decimals"]);
    if (p.value.toFixed(p.decimals).replace(".", "").length > 10)
      refuse(ctx, "Keep the number to ten digits, and put the rest in the unit", ["value"]);
  });
type Props = z.infer<typeof schema>;
/** When the wheels start to roll and when the last one lands. */
export function rollSpan(p: Props, actions: readonly TimedAction[]) {
  const startMs = actions[0]?.atMs ?? 350;
  return { startMs, endMs: startMs + p.spinMs };
}
export const manifest: Manifest<"odometer", Props> = {
  id: "odometer",
  kind: "data",
  note: "A result rolling up on counter wheels that carry like a real machine.",
  actions: ["roll"],
  cues: (p, a) => [
    { name: "counter_roll", atMs: rollSpan(p, a).startMs },
    { name: "bell", atMs: rollSpan(p, a).endMs },
  ],
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, rollSpan(p, a).endMs),
  needsMs: (p, a) => rollSpan(p, a).endMs + 700,
  minMs: 1800,
  maxPerChapter: 3,
};
