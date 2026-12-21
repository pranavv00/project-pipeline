import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  value: text(12),
  label: text(60),
  delta: text(16).optional(),
  direction: z.enum(["up", "down", "flat"]).optional(),
});
export const manifest: Manifest<"stat_callout", z.infer<typeof schema>> = {
  id: "stat_callout",
  kind: "data",
  note: "One number that matters, with what it measures.",
  actions: [],
  cues: () => [{ name: "counter_roll", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
