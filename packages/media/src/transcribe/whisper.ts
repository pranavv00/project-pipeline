import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import {
  MIN_SPEECH_COVERAGE,
  MIN_WORD_CONFIDENCE,
  repetitionLoop,
  TranscriptGap,
  WORD_WINDOW_MS,
  type Language,
  type SpeechStretch,
} from "@studio/core";
import { ffmpeg, temporary } from "../ffmpeg/run";
import { MODEL_NAME, MODEL_SHA256, verifyModel } from "./model";
import {
  assembleTranscript,
  type Recognition,
  type ReportTranscription,
  type Transcriber,
  type TranscriptionRequest,
} from "./transcript";

const execute = promisify(execFile);

// https://github.com/ggml-org/whisper.cpp/blob/master/README.md#word-level-timestamp-experimental
// https://github.com/ggml-org/whisper.cpp/blob/master/examples/cli/README.md
/** Force the requested language and disable context and temperature fallback. */
export function whisperArgs(
  model: string,
  wav: string,
  prefix: string,
  language: Language,
  cues = false,
) {
  return [
    "-m",
    model,
    "-f",
    wav,
    "-l",
    language === "en" ? "en" : "hi",
    "-mc",
    "0",
    "-t",
    "4",
    "-nf",
    "-np",
    "-ojf",
    "-of",
    prefix,
    "-ml",
    cues ? "70" : "1",
    "-sow",
    ...(cues ? ["-et", "2.2"] : []),
  ];
}

interface Segment {
  offsets: { from: number; to: number };
  text: string;
  tokens: { text: string; p: number }[];
}

/** Read full JSON, excluding control tokens from the arithmetic mean probability. */
export function parseWhisper(json: string): Recognition[] {
  const { transcription } = JSON.parse(json) as { transcription: Segment[] };
  const result: Recognition[] = [];
  for (const { offsets, text, tokens } of transcription) {
    const heard = text.trim();
    if (!heard || heard.startsWith("[") || offsets.to <= offsets.from) continue;
    const lexical = tokens.filter((t) => !t.text.startsWith("[_") && t.text.trim());
    const confidence = lexical.length
      ? lexical.reduce((sum, t) => sum + t.p, 0) / lexical.length
      : 0;
    result.push({ heard, confidence, cutStartMs: offsets.from, cutEndMs: offsets.to });
  }
  return result;
}

function assess(words: Recognition[], length: number) {
  const trusted = words.filter((w) => w.confidence >= MIN_WORD_CONFIDENCE);
  const coverage = trusted.reduce((sum, w) => sum + w.cutEndMs - w.cutStartMs, 0) / length;
  const looping = repetitionLoop(words);
  const sparse = trusted.length < Math.min(3, Math.ceil(length / 1000));
  return { words, coverage, looping, sparse };
}

/** Use 600 ms of right context but assign each onset to just one 12 s window. */
export async function transcribeWindows(
  input: TranscriptionRequest,
  cues: SpeechStretch[],
  recognise: (start: number, length: number, boost: boolean) => Promise<Recognition[]>,
  report?: ReportTranscription,
) {
  const duration = input.cutList.cutDurationMs;
  const heard: Recognition[] = [],
    gaps: TranscriptGap[] = [];
  for (let start = 0; start < duration; start += WORD_WINDOW_MS) {
    const length = Math.min(WORD_WINDOW_MS, duration - start);
    const end = start + length;
    async function attempt(boost: boolean) {
      const raw = await recognise(start, Math.min(length + 600, duration - start), boost);
      const words: Recognition[] = [];
      for (const [i, word] of raw.entries()) {
        const onset = start + word.cutStartMs;
        if (onset >= end || /\s/u.test(word.heard)) continue;
        const stop = Math.min(
          end,
          start + word.cutEndMs,
          onset + 900,
          start + (raw[i + 1]?.cutStartMs ?? Infinity),
        );
        if (stop > onset) words.push({ ...word, cutStartMs: onset, cutEndMs: stop });
      }
      return assess(words, length);
    }
    let best = await attempt(false);
    if (best.looping || best.sparse || best.coverage < MIN_SPEECH_COVERAGE) {
      const retry = await attempt(true);
      if (
        !retry.looping &&
        (best.looping ||
          (best.sparse && !retry.sparse) ||
          (retry.sparse === best.sparse && retry.coverage > best.coverage))
      )
        best = retry;
    }
    if (best.looping || best.sparse) {
      const cue = cues.some((c) => c.cutStartMs < end && c.cutEndMs > start);
      const why = best.looping
        ? "repetition"
        : best.words.some((w) => w.confidence < MIN_WORD_CONFIDENCE)
          ? "low_confidence"
          : cue
            ? "cue_only"
            : "no_words";
      gaps.push(TranscriptGap.parse({ cutStartMs: start, cutEndMs: end, why }));
    } else heard.push(...best.words);
  }
  return assembleTranscript(
    input,
    { name: "whisper.cpp", model: MODEL_NAME, modelSha256: MODEL_SHA256 },
    heard,
    report,
    gaps,
    cues,
  );
}

/** Local whisper.cpp provider. Pass a report sink to record join clamps and speech coverage. */
export class WhisperCppTranscriber implements Transcriber {
  constructor(private readonly report?: ReportTranscription) {}
  async transcribe(input: TranscriptionRequest) {
    const model = await verifyModel();
    return temporary(async (dir) => {
      const full = join(dir, "cut.wav");
      // https://ffmpeg.org/ffmpeg.html#Audio-Options and https://ffmpeg.org/ffmpeg-filters.html#volume
      await ffmpeg([
        "-i",
        resolve(input.cutFile),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        full,
      ]);
      let cpu = false;
      async function decode(wav: string, name: string, cues = false) {
        const prefix = join(dir, name);
        const args = whisperArgs(model, wav, prefix, input.language, cues);
        async function invoke() {
          await execute("whisper-cli", cpu ? [...args, "-ng"] : args, {
            timeout: 300000,
            killSignal: "SIGKILL",
            maxBuffer: 4 * 1024 * 1024,
          });
          return parseWhisper(await readFile(prefix + ".json", "utf8"));
        }
        try {
          return await invoke();
        } catch (cause) {
          if (
            (cause as NodeJS.ErrnoException).code === "ENOENT" &&
            (cause as NodeJS.ErrnoException).path === "whisper-cli"
          )
            throw new Error("Install whisper-cli (brew install whisper-cpp) and put it on PATH", {
              cause,
            });
          if (cpu) throw cause;
          cpu = true;
          return invoke();
        }
      }
      const cues = await decode(full, "cues", true);
      return transcribeWindows(
        input,
        cues,
        async (start, length, boost) => {
          const name = String(start) + (boost ? "-raised" : "");
          const wav = join(dir, name + ".wav");
          await ffmpeg([
            "-ss",
            String(start / 1000),
            "-t",
            String(length / 1000),
            "-i",
            full,
            ...(boost ? ["-af", "volume=5dB"] : []),
            wav,
          ]);
          return decode(wav, name);
        },
        this.report,
      );
    });
  }
}
