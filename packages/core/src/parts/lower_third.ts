import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  name: text(32),
  role: text(48).optional(),
});
export const manifest: Manifest<"lower_third", z.infer<typeof schema>> = {
  id: "lower_third",
  kind: "people",
  note: "Introduces a person or company by name.",
  actions: [],
  cues: () => [{ name: "card_in", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
