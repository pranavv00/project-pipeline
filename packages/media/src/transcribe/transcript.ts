import {
  captionSpelling,
  cutToSource,
  FOOTAGE_SCHEMA_VERSION,
  speechStretches,
  Transcript,
  transcriptCoverage,
  type TranscriptGap,
  TranscriptWord,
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

/** Whisper heard no usable word in the whole cut: there is nothing to make a transcript of. */
export class NoWordsHeardError extends Error {
  constructor() {
    super(
      "Whisper heard no usable words in this cut. Check that the clip has speech and that --language matches what is spoken.",
    );
    this.name = "NoWordsHeardError";
  }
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
  const speech = speechStretches(cutList);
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
  const { coverage, findings, words: trusted } = transcriptCoverage(draft, speech, cues);
  report?.({ clampedWords, coverage, findings });
  if (trusted.length === 0) throw new NoWordsHeardError();
  return Transcript.parse({ ...draft, words: trusted, gaps: findings });
}
