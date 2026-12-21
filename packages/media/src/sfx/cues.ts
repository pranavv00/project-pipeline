import type { SpokenWord } from "@studio/core";
import type { SfxName } from "./sounds";

export interface SfxCue {
  sound: SfxName;
  /** Picture time on the edited timeline. */
  atMs: number;
  /** Linear multiplier on a 0.32 full-scale peak. */
  gain: number;
}

export type SpeechSpan = Pick<SpokenWord, "startMs" | "endMs">;

export const pictureSounds = {
  cut: { sound: "pop", gain: 0.22 },
  card: { sound: "pop", gain: 0.35 },
  move: { sound: "whoosh-short", gain: 0.2 },
  transition: { sound: "whoosh-cinematic", gain: 0.22 },
  counter: { sound: "click", gain: 0.4 },
  question: { sound: "click-soft", gain: 0.4 },
  number: { sound: "pop", gain: 0.32 },
  compare: { sound: "whoosh-short", gain: 0.2 },
  entrance: { sound: "whoosh", gain: 0.2 },
  list: { sound: "pop", gain: 0.35 },
  process: { sound: "click", gain: 0.4 },
  emphasis: { sound: "click-soft", gain: 0.4 },
  statement: null,
  "verdict-no": { sound: "click", gain: 0.45 },
  "verdict-yes": { sound: "sparkle", gain: 0.2 },
  punch: { sound: "impact-bass-1", gain: 0.34 },
  problem: { sound: "impact-bass-2", gain: 0.25 },
  setup: { sound: "riser", gain: 0.16 },
  typing: { sound: "typing", gain: 0.45 },
  character: { sound: "key-press", gain: 0.35 },
  alert: { sound: "chime", gain: 0.2 },
  marker: { sound: "ping", gain: 0.2 },
  message: { sound: "notification", gain: 0.2 },
  denied: { sound: "error", gain: 0.25 },
  signalLoss: { sound: "glitch-1", gain: 0.2 },
  distortion: { sound: "glitch-2", gain: 0.2 },
  failure: { sound: "glitch-3", gain: 0.2 },
} as const satisfies Record<string, Omit<SfxCue, "atMs"> | null>;

const alternate: Partial<Record<SfxName, SfxName>> = {
  pop: "click",
  click: "pop",
  whoosh: "whoosh-short",
  "whoosh-short": "whoosh",
};
const substantial = new Set<SfxName>([
  "impact-bass-1",
  "impact-bass-2",
  "riser",
  "whoosh-cinematic",
]);

/** Keys struck in a row are one action, so the rule against repeating a sound does not thin them. */
export const keystrokes: ReadonlySet<SfxName> = new Set(["typewriter-key", "terminal-key"]);

/** Land one frame late, protecting -25 to +90 ms around each consonant. Give up after 150 ms. */
export function scheduleEffects(
  cues: readonly SfxCue[],
  words: readonly SpeechSpan[],
  durationMs: number,
) {
  const candidates = [];
  for (const cue of cues) {
    if (!Number.isFinite(cue.atMs) || cue.atMs < 0 || !Number.isFinite(cue.gain) || cue.gain < 0)
      throw new Error("Invalid cue time or gain");
    let hitMs = cue.atMs + 33;
    for (const word of words) {
      if (hitMs >= word.startMs - 25 && hitMs < word.startMs + 90) hitMs = word.startMs + 90;
    }
    if (hitMs < durationMs && hitMs <= cue.atMs + 150 && cue.gain > 0)
      candidates.push({ ...cue, hitMs });
  }
  // Larger gain wins collisions. Resolve all ties by content, never input order.
  candidates.sort(
    (a, b) =>
      b.gain - a.gain ||
      a.hitMs - b.hitMs ||
      a.atMs - b.atMs ||
      (a.sound < b.sound ? -1 : a.sound > b.sound ? 1 : 0),
  );
  const kept: (SfxCue & { hitMs: number })[] = [];
  const loud = (cue: SfxCue) => cue.gain >= 0.5 || substantial.has(cue.sound);
  for (const cue of candidates) {
    if (
      !kept.some(
        (other) => Math.abs(cue.hitMs - other.hitMs) < (loud(cue) && loud(other) ? 500 : 1),
      )
    )
      kept.push(cue);
  }
  const placed: typeof kept = [];
  for (const cue of kept.sort((a, b) => a.hitMs - b.hitMs)) {
    if (placed.at(-1)?.sound === cue.sound && !keystrokes.has(cue.sound)) {
      const next = alternate[cue.sound];
      if (next) cue.sound = next;
      else if (placed.at(-2)?.sound === cue.sound) continue;
    }
    placed.push(cue);
  }
  return placed;
}
