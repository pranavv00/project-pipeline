import type { SoundCue, SoundEffect, SoundTable, TranscriptWord } from "@studio/core";
import type { SfxCue, SfxName, SpeechSpan } from "@studio/media";

/** The mixer lands a cue's transient this long after its atMs; the plan's hitMs already includes it. */
export const MIXER_LEAD_MS = 33;

/** Which effect plays for which picture change, from the kit's picture-sound table in decibels. */
export const FOOTAGE_SOUNDS: SoundTable = {
  // Lowered from -13.2 dB to -18 dB so k3 and k5 agree on loud-cue spacing.
  hook_cut: { effect: "pop", gainDb: -18 },
  cutaway_in: { effect: "pop", gainDb: -9 },
  number_tick: { effect: "tick", gainDb: -8 },
  number_land: { effect: "pop", gainDb: -10 },
  list_item: { effect: "pop", gainDb: -9 },
  verdict: { effect: "click", gainDb: -7 },
  // Lowered from -14.0 dB to -18 dB so k3 and k5 agree on loud-cue spacing.
  camera_punch: { effect: "whoosh_short", gainDb: -18 },
};

/** The mixer's name for each contract effect. */
export const MIXER_EFFECTS: Record<SoundEffect, SfxName> = {
  pop: "pop",
  click: "click",
  click_soft: "click-soft",
  // The mixer has no tick; key-press is its shortest tap.
  tick: "key-press",
  whoosh: "whoosh",
  whoosh_short: "whoosh-short",
  impact: "impact-bass-1",
  riser: "riser",
  sparkle: "sparkle",
};

/** Turn the plan's cues into the mixer's input: same effect, linear gain, picture-change time. */
export function toMixerCues(cues: readonly SoundCue[]): SfxCue[] {
  return cues.map((cue) => ({
    sound: MIXER_EFFECTS[cue.effect],
    // k3 already adds the 33 ms lead to hitMs, and the mixer adds 33 ms again.
    atMs: Math.max(0, cue.hitMs - MIXER_LEAD_MS),
    gain: 10 ** (cue.gainDb / 20),
  }));
}

/** The transcript's words as the mixer's speech spans on the edit clock. */
export function speechSpans(words: readonly TranscriptWord[]): SpeechSpan[] {
  return words.map((w) => ({ startMs: w.cutStartMs, endMs: w.cutEndMs }));
}
