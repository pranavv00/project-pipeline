import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Language, SpokenWord } from "@studio/core";
import { temporary } from "../ffmpeg/run";
import { bytesPerMs, decode, wav, type VoiceProvider } from "./audio";

interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

function align(text: string, data: Alignment, duration: number) {
  if (data.characters.join("") !== text) throw new Error("ElevenLabs alignment differs from input");
  const words: SpokenWord[] = [];
  let current: SpokenWord | undefined;
  for (const [index, char] of data.characters.entries()) {
    if (/\s/u.test(char)) {
      current = undefined;
      continue;
    }
    const startMs = Math.round(data.character_start_times_seconds[index]! * 1000);
    const endMs = Math.min(duration, Math.round(data.character_end_times_seconds[index]! * 1000));
    if (!current) {
      current = { text: "", startMs, endMs };
      words.push(current);
    }
    current.text += char;
    current.endMs = endMs;
  }
  return words;
}

/** https://elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps */
export class ElevenLabsVoice implements VoiceProvider {
  readonly name = "elevenlabs";
  async synthesize(text: string, voiceId: string, language: Language) {
    if (process.env.VOICE_PROVIDER !== "elevenlabs")
      throw new Error("Set VOICE_PROVIDER=elevenlabs to enable live speech");
    const key = process.env.ELEVENLABS_API_KEY?.trim();
    if (!key) throw new Error("Missing ELEVENLABS_API_KEY");
    const endpoint =
      "https://api.elevenlabs.io/v1/text-to-speech/" +
      encodeURIComponent(voiceId) +
      "/with-timestamps";
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      headers: { "xi-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v2",
        language_code: language === "hinglish" ? undefined : language,
      }),
    });
    if (!response.ok) throw new Error("ElevenLabs synthesis failed with HTTP " + response.status);
    const data = (await response.json()) as { audio_base64: string; alignment: Alignment | null };
    if (!data.alignment) throw new Error("Missing ElevenLabs word alignment");
    const alignment = data.alignment;
    return temporary(async (dir) => {
      const path = join(dir, "line.mp3");
      await writeFile(path, Buffer.from(data.audio_base64, "base64"));
      const pcm = await decode(path, dir);
      return { audio: wav(pcm), words: align(text, alignment, pcm.length / bytesPerMs) };
    });
  }
}
