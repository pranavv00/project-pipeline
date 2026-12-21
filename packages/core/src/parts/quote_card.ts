import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  quote: text(160),
  attribution: text(50),
  source: text(40).optional(),
});
export const manifest: Manifest<"quote_card", z.infer<typeof schema>> = {
  id: "quote_card",
  kind: "document",
  note: "A direct quote with who said it.",
  actions: [],
  cues: () => [{ name: "page_turn", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
