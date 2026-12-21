import { z } from "zod";
import { lateFrame, text, type Manifest } from "./shared";

export const schema = z
  .strictObject({
    dateline: text(28).describe("Place or date, such as New York, July 1958"),
    headline: text(80).describe("Our own words. Never a quoted or invented real headline"),
    deck: text(100).optional(),
    mark: text(32).optional().describe("Words copied from the headline, ringed in pencil"),
  })
  .refine((p) => !p.mark || p.headline.includes(p.mark), {
    message: "Copy the marked words from the headline",
    path: ["mark"],
  });
export const PRESS_LANDS_MS = 460;
const PENCIL_MS = 1200;
export const pencilAt = (actions: readonly { atMs: number }[]) => actions[0]?.atMs ?? PENCIL_MS;
export const manifest: Manifest<"press_clipping", z.infer<typeof schema>> = {
  id: "press_clipping",
  kind: "document",
  note: "A period newspaper with a headline in our own words, always labelled illustration.",
  actions: ["mark"],
  cues: (p, a) => [
    { name: "page_turn", atMs: 0 },
    { name: "impact", atMs: PRESS_LANDS_MS },
    ...(p.mark ? [{ name: "tick" as const, atMs: pencilAt(a) }] : []),
  ],
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, p.mark ? pencilAt(a) + 300 : 600),
  minMs: 2400,
  maxPerChapter: 2,
};
