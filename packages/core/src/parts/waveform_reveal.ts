import { z } from "zod";
import { lateFrame, text, type Manifest } from "./shared";
import type { TimedAction } from "../cues";

export const schema = z.strictObject({
  /** The voice's loudness, one value per frame from the scene's start, measured by media's `waveform`. */
  levels: z.array(z.number().min(0).max(1)).min(15).max(1800),
  word: text(24),
});
type Props = z.infer<typeof schema>;
/** Levels are measured once a frame at the film's 30 frames a second. */
const LEVEL_MS = 1000 / 30;
/** When the wave breaks up into the word: on the voice, or as the levels run out. */
export const waveBreaksAt = (p: Props, actions: readonly TimedAction[]) =>
  actions[0]?.atMs ?? Math.max(0, p.levels.length * LEVEL_MS * 0.62);
export const WAVE_BREAK_MS = 520;
export const manifest: Manifest<"waveform_reveal", Props> = {
  id: "waveform_reveal",
  kind: "media",
  note: "The narrator's own waveform, live, glitching into a word. Levels are measured by code.",
  actions: ["reveal"],
  cues: (p, a) => [
    { name: "glitch", atMs: waveBreaksAt(p, a) },
    { name: "impact", atMs: waveBreaksAt(p, a) + WAVE_BREAK_MS },
  ],
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, waveBreaksAt(p, a) + WAVE_BREAK_MS),
  needsMs: (p, a) => waveBreaksAt(p, a) + WAVE_BREAK_MS + 500,
  minMs: 2000,
  maxPerChapter: 1,
  filledByCode: true,
};
