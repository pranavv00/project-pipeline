import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CutList, FOOTAGE_SCHEMA_VERSION, type Language, type SpokenWord } from "@studio/core";
import { temporary } from "../ffmpeg/run";
import { REEL_SETTINGS } from "../footage/plan";
import { WhisperCppTranscriber, type Recognition, type Transcriber } from "../transcribe";
import { bytesPerMs, estimate, type VoiceClip } from "./audio";

function normalize(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}

/** Keep ordered exact matches and interpolate missing words only between reliable anchors. */
export function alignWords(text: string, heard: Recognition[], duration: number) {
  const words = text.split(" ");
  const known = words.map(normalize);
  const actual = heard.map((w) => normalize(w.heard));
  const lengths = known.concat("").map(() => new Uint32Array(actual.length + 1));
  for (let i = known.length - 1; i >= 0; i--) {
    for (let j = actual.length - 1; j >= 0; j--) {
      lengths[i]![j] =
        known[i] && known[i] === actual[j]
          ? 1 + lengths[i + 1]![j + 1]!
          : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
    }
  }
  if (lengths[0]![0]! < words.length / 2) return;
  const result: SpokenWord[] = [];
  let start = 0;
  function fill(until: number, stop: number) {
    const missing = words.slice(result.length, until);
    if (stop - start < missing.length) return false;
    if (missing.length) {
      for (const word of estimate(missing.join(" "), stop - start)) {
        result.push({ text: word.text, startMs: start + word.startMs, endMs: start + word.endMs });
      }
    }
    return true;
  }
  for (let i = 0, j = 0; i < words.length && j < heard.length;) {
    if (known[i] && known[i] === actual[j]) {
      const { cutStartMs, cutEndMs } = heard[j]!;
      if (
        cutStartMs < start ||
        cutEndMs <= cutStartMs ||
        cutEndMs > duration ||
        !fill(i, cutStartMs)
      )
        return;
      result.push({ text: words[i]!, startMs: cutStartMs, endMs: cutEndMs });
      start = cutEndMs;
      i++;
      j++;
    } else if (lengths[i + 1]![j]! > lengths[i]![j + 1]!) i++;
    else j++;
  }
  return fill(words.length, duration) ? result : undefined;
}

/** Run the footage transcriber on a single uncut WAV. Whisper is optional for narration. */
export async function timeVoice(
  audio: Buffer,
  text: string,
  language: Language,
  transcriber: Transcriber | null = new WhisperCppTranscriber(),
): Promise<VoiceClip> {
  const measured = (audio.length - 44) / bytesPerMs;
  if (measured <= 0) throw new Error("Cannot time an empty narration clip");
  const duration = Math.floor(measured);
  if (transcriber && duration > 0) {
    const cutList = CutList.parse({
      schemaVersion: FOOTAGE_SCHEMA_VERSION,
      sourceSha256: createHash("sha256").update(audio).digest("hex"),
      sourceDurationMs: duration,
      cutDurationMs: duration,
      settings: REEL_SETTINGS,
      kept: [{ sourceStartMs: 0, sourceEndMs: duration, cutStartMs: 0 }],
      removed: [],
      verified: null,
    });
    const transcript = await temporary(async (dir) => {
      const cutFile = join(dir, "line.wav");
      await writeFile(cutFile, audio);
      return transcriber.transcribe({ cutFile, cutList, language }).catch(() => undefined);
    });
    const words = transcript && alignWords(text, transcript.words, duration);
    if (words) return { audio, words, timing: "aligned" };
  }
  return { audio, words: estimate(text, measured), timing: "estimated" };
}
