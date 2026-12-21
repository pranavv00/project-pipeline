import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  region: z.enum(["india", "asia", "europe", "usa", "world"]),
  place: text(28),
  note: text(50).optional(),
});
export const manifest: Manifest<"map_callout", z.infer<typeof schema>> = {
  id: "map_callout",
  kind: "place",
  note: "Where something happened.",
  actions: [],
  cues: () => [{ name: "ping", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
