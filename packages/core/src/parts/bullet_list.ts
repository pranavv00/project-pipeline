import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  title: text(50).optional(),
  items: z.array(text(60)).min(2).max(5),
});
export const manifest: Manifest<"bullet_list", z.infer<typeof schema>> = {
  id: "bullet_list",
  kind: "text",
  note: "2 to 5 short points that build one at a time.",
  actions: [],
  cues: () => [{ name: "tick", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
