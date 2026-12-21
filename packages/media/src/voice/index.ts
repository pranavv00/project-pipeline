import { createHash } from "node:crypto";
import {
  VoiceTrack,
  type Script,
  type VoicedLine,
  type Language,
  type SpokenWord,
} from "@studio/core";
import type { ObjectStore } from "@studio/storage";
import { prepareSpeech, timeCaptions, withoutPhones } from "../speech";
import { bytesPerMs, wav, type VoiceProvider, type VoiceClip, type VoiceTiming } from "./audio";

export { FakeVoice, SayVoice, type VoiceProvider, type VoiceClip, type VoiceTiming } from "./audio";
export { KokoroVoice, downloadKokoro, KOKORO_VOICES } from "./kokoro";
export { ElevenLabsVoice } from "./elevenlabs";

interface TrackOptions {
  script: Script;
  provider: VoiceProvider;
  voiceId: string;
  store: ObjectStore;
  pronunciation?: Record<string, string>;
  audioKey?: string;
}

function digest(input: string | Buffer) {
  return createHash("sha256").update(input).digest("hex");
}

function validate(clip: VoiceClip, text: string) {
  const duration = (clip.audio.length - 44) / bytesPerMs;
  if (clip.words.map((word) => word.text).join(" ") !== text)
    throw new Error("Voice did not align every spoken word");
  let previous = 0;
  for (const word of clip.words) {
    if (!(word.startMs >= previous && word.endMs > word.startMs && word.endMs <= duration)) {
      throw new Error("Invalid timing for word " + word.text);
    }
    previous = word.endMs;
  }
}

async function lineAudio(
  { store, provider, voiceId }: TrackOptions,
  text: string,
  language: Language,
) {
  const expected = provider.supportsPhonemes ? withoutPhones(text) : text;
  const hash = digest(
    JSON.stringify([provider.cacheKey ?? provider.name, voiceId, language, text]),
  );
  const key = "voice/lines/v1/" + hash + ".json";
  if (await store.head(key)) {
    const cached = JSON.parse((await store.get(key)).toString()) as {
      timing?: VoiceTiming;
      audio: string;
      words: SpokenWord[];
    };
    const clip = {
      timing: cached.timing,
      audio: Buffer.from(cached.audio, "base64"),
      words: cached.words,
    };
    validate(clip, expected);
    return clip;
  }
  const clip = await provider.synthesize(text, voiceId, language);
  validate(clip, expected);
  const entry = JSON.stringify({
    timing: clip.timing,
    audio: clip.audio.toString("base64"),
    words: clip.words,
  });
  await store.put(key, Buffer.from(entry), { contentType: "application/json" });
  return clip;
}

/** Assemble cached lines and regenerate captions from current display text on every run. */
export async function buildVoiceTrack(
  options: TrackOptions,
): Promise<VoiceTrack & { timing: VoiceTiming; lineTimings: Record<string, VoiceTiming> }> {
  const { script, provider, voiceId, store, pronunciation } = options;
  const lines: VoicedLine[] = [];
  const lineTimings: Record<string, VoiceTiming> = {};
  const parts: Buffer[] = [];
  const gap = Buffer.alloc(140 * bytesPerMs);
  let bytes = 0;
  for (const line of script.lines) {
    const { tokens, spokenText } = prepareSpeech(
      line.text,
      script.language,
      pronunciation,
      provider.supportsPhonemes,
    );
    const clip = await lineAudio(options, spokenText, script.language);
    lineTimings[line.id] = clip.timing ?? (provider.name === "say" ? "estimated" : "model");
    if (lines.length) {
      parts.push(gap);
      bytes += gap.length;
    }
    const startMs = bytes / bytesPerMs;
    const pcm = clip.audio.subarray(44);
    parts.push(pcm);
    bytes += pcm.length;
    const timed = clip.words.map((word) => ({
      text: word.text,
      startMs: startMs + word.startMs,
      endMs: startMs + word.endMs,
    }));
    const captions = timeCaptions(tokens, timed);
    // Collapse multi-word respellings back to the source name. Numbers retain expanded word times.
    let index = 0;
    const words = tokens.flatMap((token, i) => {
      const span = timed.slice(index, index + token.words.length);
      index += span.length;
      if (token.highlight) return span;
      const { text, startMs, endMs } = captions[i]!;
      return [{ text, startMs, endMs }];
    });
    lines.push({
      lineId: line.id,
      startMs,
      endMs: bytes / bytesPerMs,
      spokenText: provider.supportsPhonemes ? withoutPhones(spokenText) : spokenText,
      words,
      captions,
    });
  }
  const audio = wav(Buffer.concat(parts));
  const audioKey = options.audioKey ?? "voice/tracks/" + digest(audio) + ".wav";
  const kinds = Object.values(lineTimings);
  const timing = kinds.includes("estimated")
    ? "estimated"
    : kinds.includes("aligned")
      ? "aligned"
      : "model";
  const track = VoiceTrack.parse({
    timing,
    provider: provider.name,
    voiceId,
    audioKey,
    durationMs: bytes / bytesPerMs,
    lines,
  });
  await store.put(audioKey, audio, { contentType: "audio/wav" });
  return { ...track, timing, lineTimings };
}
