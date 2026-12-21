import { type CutList, Transcript, TranscriptGap, type TranscriptWord } from "../footage";

// Leave room for breathing and cut padding, while requiring three quarters of speech.
export const MIN_SPEECH_COVERAGE = 0.75;
// Mean token probability below one in three is weak evidence even for mixed-script words.
export const MIN_WORD_CONFIDENCE = 0.33;
export const WORD_WINDOW_MS = 12000;

export interface SpeechStretch {
  cutStartMs: number;
  cutEndMs: number;
}

/** Each kept range of a cut as one speech stretch on the edit clock. */
export function speechStretches(cut: Pick<CutList, "kept" | "cutDurationMs">): SpeechStretch[] {
  return cut.kept.map((r, i) => ({
    cutStartMs: r.cutStartMs,
    cutEndMs: cut.kept[i + 1]?.cutStartMs ?? cut.cutDurationMs,
  }));
}

function overlap(a: SpeechStretch, b: SpeechStretch) {
  return Math.max(0, Math.min(a.cutEndMs, b.cutEndMs) - Math.max(a.cutStartMs, b.cutStartMs));
}

/** Apply the kit's dominance test and catch repeated short phrases too. */
export function repetitionLoop(words: readonly Pick<TranscriptWord, "heard">[]) {
  if (words.length < 8) return false;
  const tokens = words.map((w) => w.heard.toLowerCase().replace(/[.,!?।]+$/u, ""));
  const counts = new Map<string, number>();
  for (const token of tokens) {
    const n = (counts.get(token) ?? 0) + 1;
    if (n > Math.max(5, words.length * 0.4)) return true;
    counts.set(token, n);
  }
  for (let size = 1; size <= 5; size++) {
    let run = 0;
    for (let i = size; i < tokens.length; i++) {
      run = tokens[i] === tokens[i - size] ? run + 1 : 0;
      if (run + size >= Math.max(8, 4 * size)) return true;
    }
  }
  return false;
}

/** Measure trusted word time over ordered, disjoint speech ranges, before enforcing the gate. */
export function transcriptCoverage(
  t: Transcript,
  speech: readonly SpeechStretch[],
  cues: readonly SpeechStretch[] = [],
) {
  const findings = [...t.gaps];
  const words: TranscriptWord[] = [];
  const windows = new Map<number, TranscriptWord[]>();
  for (const word of t.words) {
    const key = Math.floor(word.cutStartMs / WORD_WINDOW_MS);
    const window = windows.get(key) ?? [];
    window.push(word);
    windows.set(key, window);
  }
  for (const window of windows.values()) {
    if (repetitionLoop(window)) {
      findings.push(
        TranscriptGap.parse({
          cutStartMs: window[0]!.cutStartMs,
          cutEndMs: window.at(-1)!.cutEndMs,
          why: "repetition",
        }),
      );
      continue;
    }
    for (const word of window) {
      if (word.confidence < MIN_WORD_CONFIDENCE && !word.corrected) {
        findings.push({
          cutStartMs: word.cutStartMs,
          cutEndMs: word.cutEndMs,
          why: "low_confidence",
          detail: word.heard,
        });
      } else words.push(word);
    }
  }
  const occupied = [...words, ...findings].sort((a, b) => a.cutStartMs - b.cutStartMs);
  let total = 0,
    covered = 0,
    previous = 0;
  for (const stretch of speech) {
    const { cutStartMs, cutEndMs } = stretch;
    if (cutStartMs < previous || cutEndMs <= cutStartMs || cutEndMs > t.cutDurationMs)
      throw new RangeError("Speech stretches must be ordered and disjoint inside the edit");
    previous = cutEndMs;
    total += cutEndMs - cutStartMs;
    let cursor = cutStartMs;
    const missing = (end: number) => {
      if (end <= cursor) return;
      const hole = { cutStartMs: cursor, cutEndMs: end };
      const cueOnly = cues.some(
        (c) => overlap(c, hole) > 0 && !words.some((w) => overlap(w, c) > 0),
      );
      // Short inter-word pauses still count against coverage.
      if (cueOnly || end - cursor >= 400 || (cursor === cutStartMs && end === cutEndMs))
        findings.push(TranscriptGap.parse({ ...hole, why: cueOnly ? "cue_only" : "no_words" }));
    };
    for (const part of occupied) {
      if (part.cutStartMs >= cutEndMs) break;
      if (part.cutEndMs <= cursor) continue;
      missing(part.cutStartMs);
      if ("heard" in part) covered += overlap(part, stretch);
      cursor = Math.max(cursor, part.cutEndMs);
    }
    missing(cutEndMs);
  }
  findings.sort((a, b) => a.cutStartMs - b.cutStartMs);
  const coverage = total ? covered / total : 0;
  return { coverage, findings, words, accepted: coverage >= MIN_SPEECH_COVERAGE };
}

/** The coverage gate's answer: the cleaned transcript, or why it is refused. */
export type CoverageCheck =
  | { ok: true; transcript: Transcript; coverage: number; findings: TranscriptGap[] }
  | { ok: false; reason: string; coverage: number; findings: TranscriptGap[] };

/** Drop untrusted words into gaps, and refuse a transcript whose words cover too little speech. */
export function checkCoverage(
  t: Transcript,
  speech: readonly SpeechStretch[],
  cues: readonly SpeechStretch[] = [],
): CoverageCheck {
  const { coverage, findings, words, accepted } = transcriptCoverage(t, speech, cues);
  if (!accepted || words.length === 0)
    return {
      ok: false,
      coverage,
      findings,
      reason:
        `The words heard cover ${(coverage * 100).toFixed(1)}% of the speech, ` +
        `below the ${MIN_SPEECH_COVERAGE * 100}% needed. Check the clip's sound and that ` +
        `--language matches what is spoken, then run the edit again.`,
    };
  return {
    ok: true,
    coverage,
    findings,
    transcript: Transcript.parse({ ...t, words, gaps: findings }),
  };
}
