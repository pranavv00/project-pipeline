import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  device: z.enum(["phone", "browser"]),
  title: text(40).optional(),
  lines: z.array(text(50)).min(1).max(5),
  badge: text(20).optional(),
});
export const manifest: Manifest<"device_mockup", z.infer<typeof schema>> = {
  id: "device_mockup",
  kind: "system",
  note: "A product or app moment, drawn as a phone or browser.",
  actions: [],
  cues: () => [{ name: "card_in", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
