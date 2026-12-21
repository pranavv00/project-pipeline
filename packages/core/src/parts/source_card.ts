import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  publisher: text(30),
  headline: text(90),
  date: text(20).optional(),
});
export const manifest: Manifest<"source_card", z.infer<typeof schema>> = {
  id: "source_card",
  kind: "document",
  note: "Shows where a claim comes from.",
  actions: [],
  cues: () => [{ name: "page_turn", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
