import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({ name: text(48), dates: text(24), role: text(64) });
export const manifest: Manifest<"name_card", z.infer<typeof schema>> = {
  id: "name_card",
  kind: "people",
  note: "Introduce a person with initials, name, dates and role.",
  actions: ["reveal"],
  cues: (_, a) => [
    { name: "card_in", atMs: 0 },
    { name: "stamp", atMs: a[0]?.atMs ?? 320 },
  ],
  busiestAt: (_, durationMs, a) =>
    Math.min(durationMs - 1, Math.max(durationMs * 0.84, (a.at(-1)?.atMs ?? 0) + 360)),
  minMs: 1800,
  maxPerChapter: 4,
};
