import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  title: text(100),
  /** The film's real narration, in order. A line with a heading opens a chapter. */
  lines: z
    .array(z.strictObject({ heading: text(60).optional(), text: text(400) }))
    .min(1)
    .max(400),
  linesPerSecond: z.number().min(0.5).max(20).default(3),
});
export const manifest: Manifest<"script_scroll", z.infer<typeof schema>> = {
  id: "script_scroll",
  kind: "text",
  note: "The film's own script scrolling, filled by code.",
  actions: [],
  cues: () => [{ name: "page_turn", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.6,
  minMs: 1500,
  maxPerChapter: 1,
  filledByCode: true,
};
