import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  title: text(50),
  rows: z
    .array(
      z.strictObject({
        label: text(32),
        value: text(16),
        op: z.enum(["+", "-", "×", "÷"]).optional(),
      }),
    )
    .min(1)
    .max(4),
  result: z.strictObject({ label: text(32), value: text(16) }),
  note: text(60).optional(),
});
export const manifest: Manifest<"worked_math", z.infer<typeof schema>> = {
  id: "worked_math",
  kind: "data",
  note: "A worked rupee example that adds up to one result. Label it as an example.",
  actions: [],
  cues: () => [{ name: "counter_roll", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
