import { z } from "zod";
import { text, type Manifest } from "./shared";
import type { TimedAction } from "../cues";
const segments = new Intl.Segmenter("hi", { granularity: "grapheme" });
/** Shared by the carriage and the mixer so combining marks never strike separately. */
export function typingSteps(p: z.infer<typeof schema>, actions: readonly TimedAction[]) {
  const start = actions[0]?.atMs ?? 180;
  return Array.from(segments.segment(p.text.replace(/\s+/g, " ")), ({ segment }, i) => ({
    segment,
    atMs: start + i * p.msPerKey,
  }));
}

export const schema = z.strictObject({
  text: text(140),
  msPerKey: z.int().min(15).max(400).default(55),
});
export const manifest: Manifest<"typewriter_page", z.infer<typeof schema>> = {
  id: "typewriter_page",
  kind: "text",
  note: "Type a short passage one character at a time on paper.",
  actions: ["type"],
  cues: (p, a) => typingSteps(p, a).map(({ atMs }) => ({ name: "type_key", atMs })),
  busiestAt: (p, durationMs, a) =>
    Math.min(durationMs - 1, Math.max(durationMs * 0.84, typingSteps(p, a).at(-1)!.atMs + 100)),
  minMs: 800,
  maxPerChapter: 4,
};
