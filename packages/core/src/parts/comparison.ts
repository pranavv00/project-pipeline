import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  title: text(50).optional(),
  left: z.strictObject({ heading: text(24), points: z.array(text(40)).min(1).max(4) }),
  right: z.strictObject({ heading: text(24), points: z.array(text(40)).min(1).max(4) }),
  verdict: text(50).optional(),
});
export const manifest: Manifest<"comparison", z.infer<typeof schema>> = {
  id: "comparison",
  kind: "data",
  note: "Two options, side by side.",
  actions: [],
  cues: () => [{ name: "whoosh", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
