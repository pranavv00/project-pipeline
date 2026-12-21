import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  title: text(50).optional(),
  events: z
    .array(z.strictObject({ when: text(14), what: text(50) }))
    .min(2)
    .max(5),
});
export const manifest: Manifest<"timeline", z.infer<typeof schema>> = {
  id: "timeline",
  kind: "time",
  note: "2 to 5 dated events in order.",
  actions: [],
  cues: () => [{ name: "ruler_slide", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
