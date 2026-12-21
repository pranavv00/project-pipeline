import {
  captionSpelling,
  checkedTranscript,
  cutToSource,
  FOOTAGE_SCHEMA_VERSION,
  type TranscriptGap,
  TranscriptWord,
  type Transcript,
  type CutList,
  type Language,
  type SpeechStretch,
} from "@studio/core";

export interface TranscriptionRequest {
  cutFile: string;
  cutList: CutList;
  language: Language;
}

export interface Transcriber {
  transcribe(input: TranscriptionRequest): Promise<Transcript>;
}

export interface Recognition extends SpeechStretch {
  heard: string;
  confidence: number;
}

export interface TranscriptionReport {
  clampedWords: number;
  coverage: number;
  findings: TranscriptGap[];
}

export type ReportTranscription = (report: TranscriptionReport) => void;

/** Each kept stretch is speech on the edit clock, including the cutter's small pads. */
export function speechRanges(cut: CutList) {
  return cut.kept.map((r, i) => ({
    cutStartMs: r.cutStartMs,
    cutEndMs: cut.kept[i + 1]?.cutStartMs ?? cut.cutDurationMs,
  }));
}

/** Project onsets through the cut once and stop both clocks at the same join. */
export function assembleTranscript(
  { cutList, language }: TranscriptionRequest,
  engine: Transcript["engine"],
  heard: Recognition[],
  report?: ReportTranscription,
  gaps: TranscriptGap[] = [],
  cues: SpeechStretch[] = [],
): Transcript {
  const { cutDurationMs } = cutList;
  const speech = speechRanges(cutList);
  let clampedWords = 0;
  const words: TranscriptWord[] = [];
  for (const word of heard) {
    const { cutStartMs } = word;
    const range = speech.find((r) => cutStartMs >= r.cutStartMs && cutStartMs < r.cutEndMs);
    if (!range) throw new RangeError("Word outside the cut");
    const sourceStartMs = cutToSource(cutList, cutStartMs);
    const cutEndMs = Math.min(word.cutEndMs, range.cutEndMs);
    if (cutEndMs < word.cutEndMs && cutEndMs < cutDurationMs) clampedWords++;
    words.push(
      TranscriptWord.parse({
        ...word,
        cutEndMs,
        sourceStartMs,
        sourceEndMs: sourceStartMs + cutEndMs - cutStartMs,
        language: /[\u0900-\u097f]/u.test(word.heard)
          ? "hi"
          : /[A-Za-z]/u.test(word.heard)
            ? "en"
            : "other",
        roman: captionSpelling(word.heard, language),
      }),
    );
  }
  const draft: Transcript = {
    schemaVersion: FOOTAGE_SCHEMA_VERSION,
    engine,
    language,
    cutDurationMs,
    words,
    gaps,
  };
  return checkedTranscript(draft, speech, cues, result => report?.({clampedWords,...result}));
}
