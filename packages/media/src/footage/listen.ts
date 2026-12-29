import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { captionSpelling, repetitionLoop, words as tokens, type Language } from "@studio/core";
import { ffmpeg, temporary } from "../ffmpeg/run";
import { MODEL_NAME, MODEL_SHA256, verifyModel } from "../transcribe/model";
import {
  assembleTranscript,
  type Transcriber,
  type TranscriptionRequest,
} from "../transcribe/transcript";
import { whisperArgs } from "../transcribe/whisper";
import { detectSilences, REEL_SETTINGS, type Interval } from "./plan";
import { partsOf } from "./recording";

/** One word on the recording's clock. */
export interface SpokenWord {
  heard: string;
  roman: string;
  confidence: number;
  sourceStartMs: number;
  sourceEndMs: number;
}

/** Hears one part of a recording's voice, up to 30 seconds. An empty answer means no speech. */
export interface Listener {
  hear(voice: string, part: Interval, language: Language): Promise<SpokenWord[]>;
}

/**
 * Whisper writes in the style of the text before. Without any it often leaves out every full stop,
 * and a moment has to end on a finished sentence.
 */
const BEFORE: Record<"en" | "hi", string> = {
  en: "Hello, how are you? I am well. Let us begin.",
  hi: "नमस्ते, आप कैसे हैं? मैं ठीक हूँ। चलिए, शुरू करते हैं।",
};

interface Segment {
  offsets: { from: number; to: number };
  text: string;
  tokens: { text: string; p: number }[];
}

/** The words of one answer. Whisper gives some words no length; they still were said. */
export function spokenWords(json: string, part: Interval, language: Language): SpokenWord[] {
  const { transcription } = JSON.parse(json) as { transcription: Segment[] };
  const length = part.sourceEndMs - part.sourceStartMs;
  const words: SpokenWord[] = [];
  let cursor = 0;
  for (const { offsets, text, tokens: parts } of transcription) {
    const heard = text.trim();
    // A tag such as [MUSIC] or (applause) is not a word, and neither is a lone dash.
    if (/^[[(]/.test(heard) || !/[\p{L}\p{N}]/u.test(heard)) continue;
    const from = Math.max(cursor, offsets.from);
    // A last word before music can seem to last through it.
    const to = Math.min(length, Math.max(from + 60, Math.min(offsets.to, from + 1200)));
    if (to <= from) break;
    cursor = to;
    const spoken = parts.filter((t) => !t.text.startsWith("[_") && t.text.trim());
    words.push({
      heard,
      roman: captionSpelling(heard, language),
      confidence: spoken.reduce((sum, t) => sum + t.p, 0) / Math.max(1, spoken.length),
      sourceStartMs: part.sourceStartMs + from,
      sourceEndMs: part.sourceStartMs + to,
    });
  }
  const said = tokens(words.map((w) => w.heard).join(" ")).join(" ");
  // Over noise it can repeat one phrase, or read back the text it was given.
  if (
    repetitionLoop(words) ||
    tokens(BEFORE[language === "en" ? "en" : "hi"])
      .join(" ")
      .includes(said)
  )
    return [];
  return words;
}

/**
 * Hears speech with the model that writes the captions, in stretches of up to 30 seconds that start
 * and end in a silence. A stretch cut in the middle of a sentence loses words at its edges, and no
 * moment can be chosen or captioned well from those.
 */
export class SentenceListener implements Listener, Transcriber {
  private model?: Promise<string>;

  async hear(voice: string, part: Interval, language: Language) {
    const model = await (this.model ??= verifyModel());
    return temporary(async (dir) => {
      const wav = join(dir, "part.wav");
      await ffmpeg([
        ...["-v", "error", "-ss", String(part.sourceStartMs / 1000)],
        ...["-t", String((part.sourceEndMs - part.sourceStartMs) / 1000)],
        ...["-i", resolve(voice), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav],
      ]);
      const args = [
        ...whisperArgs(model, wav, join(dir, "part"), language),
        // The later value wins. With no context at all the text before would be ignored.
        ...["-mc", "64", "--prompt", BEFORE[language === "en" ? "en" : "hi"]],
      ];
      const hear = (more: string[] = []) =>
        promisify(execFile)("whisper-cli", [...args, ...more], {
          timeout: 300_000,
          killSignal: "SIGKILL",
          maxBuffer: 4 * 1024 * 1024,
        });
      try {
        await hear();
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code === "ENOENT")
          throw new Error("Install whisper-cli (brew install whisper-cpp) and put it on PATH", {
            cause,
          });
        // The graphics chip can be busy or missing. The processor is slower and always there.
        await hear(["-ng"]);
      }
      return spokenWords(await readFile(join(dir, "part.json"), "utf8"), part, language);
    });
  }

  /** The words of one short, for its captions. */
  async transcribe(input: TranscriptionRequest) {
    const { cutFile, cutList, language } = input;
    const quiet = await detectSilences(cutFile, { ...REEL_SETTINGS, minSilenceMs: 150 });
    const words: SpokenWord[] = [];
    // Shorter stretches than for choosing: the word times stay close to the voice.
    for (const part of partsOf(cutList.cutDurationMs, Array.isArray(quiet) ? quiet : [], 10_000))
      words.push(...(await this.hear(cutFile, part, language)));
    return assembleTranscript(
      input,
      { name: "whisper.cpp", model: MODEL_NAME, modelSha256: MODEL_SHA256 },
      words.map(({ heard, confidence, sourceStartMs, sourceEndMs }) => ({
        ...{ heard, confidence },
        ...{ cutStartMs: sourceStartMs, cutEndMs: sourceEndMs },
      })),
    );
  }
}
