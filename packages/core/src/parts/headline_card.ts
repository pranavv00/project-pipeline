import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z
  .strictObject({
    kicker: text(24).optional(),
    headline: text(70),
    subhead: text(90).optional(),
    /** Words copied from the headline to set apart in the accent. Numbers are set apart anyway. */
    emphasis: text(30).optional(),
  })
  .refine((card) => !card.emphasis || card.headline.includes(card.emphasis), {
    message: "emphasis must be copied exactly from the headline",
    path: ["emphasis"],
  });
export const manifest: Manifest<"headline_card", z.infer<typeof schema>> = {
  id: "headline_card",
  kind: "text",
  note: "Opens a story or a section. One strong line.",
  actions: [],
  cues: () => [{ name: "card_in", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
