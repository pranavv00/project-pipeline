import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  /** Real source files of this film, whole and unedited, in the order they scroll past. */
  files: z
    .array(z.strictObject({ path: text(100), code: z.string().min(1).max(40_000) }))
    .min(1)
    .max(12),
  linesPerSecond: z.number().min(1).max(60).default(14),
});
export const manifest: Manifest<"code_scroll", z.infer<typeof schema>> = {
  id: "code_scroll",
  kind: "code",
  note: "The film's own source code scrolling, filled by code.",
  actions: [],
  cues: () => [{ name: "whoosh", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.6,
  minMs: 1500,
  maxPerChapter: 1,
  filledByCode: true,
};
