import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Language, SpokenWord } from "@studio/core";
import { ffmpeg, run, temporary } from "../ffmpeg/run";

export type VoiceTiming = "model" | "aligned" | "estimated";

export interface VoiceClip {
  /** Providers with native timestamps may omit this. */
  timing?: VoiceTiming;
  /** Canonical 24 kHz mono signed 16-bit WAV with a 44-byte header. */
  audio: Buffer;
  words: SpokenWord[];
}

export interface VoiceProvider {
  readonly name: string;
  readonly cacheKey?: string;
  readonly supportsPhonemes?: boolean;
  synthesize(text: string, voiceId: string, language: Language): Promise<VoiceClip>;
}

export const bytesPerMs = 48;

/** Wrap mono PCM in a fixed header so cached lines join without transcoding. */
export function wav(pcm: Buffer) {
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24000, 24);
  header.writeUInt32LE(48000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Decode provider output into the same sample clock as FakeVoice. */
export async function decode(file: string, dir: string) {
  const raw = join(dir, "voice.pcm");
  await ffmpeg(["-i", file, "-ac", "1", "-ar", "24000", "-f", "s16le", raw]);
  return readFile(raw);
}

/** Distribute the measured duration using syllable counts and punctuation pauses. */
export function estimate(text: string, measuredMs?: number) {
  const words = text.split(/\s+/);
  const weights = words.map((word) => {
    const syllables = word.match(/[aeiouy]+|[अ-ह]/gi)?.length ?? 1;
    return 160 + 90 * syllables + (/[.!?,।]$/.test(word) ? 90 : 0);
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  // Reserve time for every word, even in a short gap between Whisper anchors.
  const duration = measuredMs ?? total;
  const reserve = measuredMs === undefined ? 0 : Math.min(1, duration / words.length);
  const remaining = Math.max(0, duration - reserve * words.length);
  const scale = remaining / total;
  let cursor = 0;
  return words.map((text, i) => {
    const startMs = reserve * i + Math.floor(cursor * scale);
    cursor += weights[i]!;
    return {
      text,
      startMs,
      endMs: i === words.length - 1 ? duration : reserve * (i + 1) + Math.floor(cursor * scale),
    };
  });
}

/** Deterministic tone bursts with short fades to avoid clicks between words. */
export class FakeVoice implements VoiceProvider {
  readonly name = "fake";
  synthesize(text: string, _voiceId: string, _language: Language) {
    const words = estimate(text);
    const pcm = Buffer.alloc(words.at(-1)!.endMs * bytesPerMs);
    for (const word of words) {
      const hz = 180 + (word.text.codePointAt(0)! % 100);
      const length = (word.endMs - word.startMs - 35) * 24;
      for (let i = 0; i < length; i++) {
        const envelope = Math.min(1, i / 240, (length - i) / 240);
        const sample = 3000 * envelope * Math.sin((2 * Math.PI * hz * i) / 24000);
        pcm.writeInt16LE(Math.round(sample), word.startMs * bytesPerMs + 2 * i);
      }
    }
    return Promise.resolve({ words, audio: wav(pcm) });
  }
}

/** macOS say supplies no alignment. Estimate word spans over the measured PCM duration. */
export class SayVoice implements VoiceProvider {
  readonly name = "say";
  synthesize(text: string, voiceId: string, _language: Language) {
    return temporary(async (dir) => {
      const path = join(dir, "line.aiff");
      await run("say", ["-v", voiceId, "-o", path, "--", text]);
      const pcm = await decode(path, dir);
      if (!pcm.length) throw new Error("macOS say returned empty audio for voice " + voiceId);
      return {
        timing: "estimated" as const,
        audio: wav(pcm),
        words: estimate(text, pcm.length / bytesPerMs),
      };
    });
  }
}
