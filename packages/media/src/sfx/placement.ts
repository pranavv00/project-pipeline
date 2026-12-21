import { CRAFT_RULES, type SpokenWord, type CaptionToken } from "@studio/core";
import { keystrokes, scheduleEffects, type SfxCue, type SpeechSpan } from "./cues";

type Word = SpokenWord & { highlight?: boolean };
const stressed = (word: Word) => word.highlight || /\p{N}/u.test(word.text);
const contains = (span: SpeechSpan, ms: number) => span.startMs <= ms && ms < span.endMs;

// Keep the reel mixer's consonant protection when searching silence on either side.
function nearestGap(atMs: number, spans: readonly SpeechSpan[], durationMs: number) {
  let before = Math.floor(atMs),
    after = Math.ceil(atMs);
  for (const span of spans) {
    if (contains(span, after)) after = Math.ceil(span.endMs);
  }
  for (let i = spans.length - 1; i >= 0; i--) {
    const span = spans[i]!;
    if (contains(span, before)) before = Math.ceil(span.startMs) - 1;
  }
  return [after, before]
    .filter((ms) => ms >= 33 && ms < durationMs && Math.abs(ms - atMs) <= 250)
    .sort((a, b) => Math.abs(a - atMs) - Math.abs(b - atMs))[0];
}

const { minGapMs, loudGainDbAbove, quietEffects } = CRAFT_RULES.sound_loud_spacing.threshold;
const { maxConsecutive } = CRAFT_RULES.sound_no_triple_repeat.threshold;
const quiet = new Set<string>(quietEffects);
const loud = (cue: SfxCue) =>
  !quiet.has(cue.sound.replaceAll("-", "_")) && 20 * Math.log10(cue.gain) > loudGainDbAbove;

function hasNearbyHit(hits: ReadonlyMap<number, number>, hitMs: number, spacing: number) {
  const bucket = Math.floor(hitMs / spacing);
  return [bucket - 1, bucket, bucket + 1].some(
    (index) => Math.abs(hitMs - (hits.get(index) ?? Infinity)) < spacing,
  );
}

/** Prepare mixer inputs on the film clock, protecting both spoken and displayed numbers. */
export function placeFilmEffects(
  cues: readonly SfxCue[],
  words: readonly Word[],
  durationMs: number,
  captions: readonly CaptionToken[] = [],
): SfxCue[] {
  const speech = [...words].sort((a, b) => a.startMs - b.startMs);
  const stress = [...speech, ...captions].filter(stressed);
  const blocked = [
    ...speech.map(({ startMs, endMs }) => ({
      startMs: startMs - 25,
      endMs: Math.max(endMs, startMs + 90),
    })),
    ...stress,
  ].sort((a, b) => a.startMs - b.startMs);
  const candidates: (SfxCue & { hitMs: number })[] = [];
  for (const cue of cues) {
    if (cue.atMs >= durationMs) continue;
    // Check the final sample too: the mixer delays each hit and can advance it past a consonant.
    const [scheduled] = scheduleEffects([cue], speech, durationMs);
    if (
      stress.some(
        (span) =>
          contains(span, cue.atMs) ||
          (scheduled &&
            (contains(span, scheduled.hitMs) ||
              contains(span, Math.round(scheduled.hitMs * 48) / 48))),
      )
    ) {
      const hitMs = nearestGap(cue.atMs, blocked, durationMs);
      // The mixer adds one frame. A gap already clears all consonant guards.
      if (hitMs !== undefined && cue.gain > 0) candidates.push({ ...cue, atMs: hitMs - 33, hitMs });
    } else if (scheduled) candidates.push(scheduled);
  }

  // Keep the strongest hit in each collision, then count repeats on the surviving sequence.
  candidates.sort((a, b) => b.gain - a.gain || a.hitMs - b.hitMs || a.sound.localeCompare(b.sound));
  // Each spacing bucket can hold at most one hit, even on a feature-length timeline.
  const hits = new Map<number, number>();
  const loudHits = new Map<number, number>();
  const kept: typeof candidates = [];
  for (const cue of candidates) {
    const isLoud = loud(cue);
    if (hasNearbyHit(hits, cue.hitMs, 1) || (isLoud && hasNearbyHit(loudHits, cue.hitMs, minGapMs)))
      continue;
    hits.set(Math.floor(cue.hitMs), cue.hitMs);
    if (isLoud) loudHits.set(Math.floor(cue.hitMs / minGapMs), cue.hitMs);
    kept.push(cue);
  }
  const result: SfxCue[] = [];
  let run = 0;
  for (const { sound, gain, atMs } of kept.sort((a, b) => a.hitMs - b.hitMs)) {
    run = result.at(-1)?.sound === sound ? run + 1 : 1;
    if (run <= maxConsecutive || keystrokes.has(sound)) result.push({ sound, gain, atMs });
  }
  return result;
}
