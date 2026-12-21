import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  cta: text(50),
  handle: text(30).optional(),
  nextTease: text(70).optional(),
});
export const manifest: Manifest<"end_card", z.infer<typeof schema>> = {
  id: "end_card",
  kind: "structure",
  note: "The sign-off and the ask. Always last.",
  actions: [],
  cues: () => [{ name: "bell", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 1,
};
