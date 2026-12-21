import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Language } from "@studio/core";
import type { KokoroTTS } from "kokoro-js";
import { withoutPhones } from "../speech";
import type { Transcriber } from "../transcribe";
import { fileDigest } from "../transcribe/model";
import { timeVoice } from "./align";
import { wav, type VoiceProvider } from "./audio";

// https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231
const revision = "1939ad2a8e416c0acfeecc08a694d14ef25f2231";
const weights = {
  q8: ["model_quantized.onnx", "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478"],
  fp32: ["model.onnx", "8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb"],
  fp16: ["model_fp16.onnx", "ba4527a874b42b21e35f468c10d326fdff3c7fc8cac1f85e9eb6c0dfc35c334a"],
  q4: ["model_q4.onnx", "04cf570cf9c4153694f76347ed4b9a48c1b59ff1de0999e6605d123966b197c7"],
  q4f16: ["model_q4f16.onnx", "d1a508a6a29671ead84fac99c7401fbd3c21a583fc6ed1406d1ec974d53bf45f"],
} as const;

type Precision = keyof typeof weights;
interface Options {
  cache?: string;
  dtype?: Precision;
  transcriber?: Transcriber | null;
}

export const KOKORO_VOICES = {
  en: [
    "af_alloy",
    "af_aoede",
    "af_bella",
    "af_heart",
    "af_jessica",
    "af_kore",
    "af_nicole",
    "af_nova",
    "af_river",
    "af_sarah",
    "af_sky",
    "am_adam",
    "am_echo",
    "am_eric",
    "am_fenrir",
    "am_liam",
    "am_michael",
    "am_onyx",
    "am_puck",
    "am_santa",
    "bf_alice",
    "bf_emma",
    "bf_isabella",
    "bf_lily",
    "bm_daniel",
    "bm_fable",
    "bm_george",
    "bm_lewis",
  ],
  hi: ["hf_alpha", "hf_beta", "hm_omega", "hm_psi"],
} as const;

async function modelFolder(options: Options, download: boolean) {
  const folder = resolve(options.cache || process.env.KOKORO_CACHE || ".studio/kokoro");
  const dtype = options.dtype ?? "q8";
  const [file, hash] = weights[dtype];
  const files = {
    "config.json": "df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f",
    "tokenizer.json": "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34",
    "tokenizer_config.json": "be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20",
    ["onnx/" + file]: hash,
  };
  for (const [name, expected] of Object.entries(files)) {
    const path = join(folder, name);
    const digest = await fileDigest(path).catch(() => undefined);
    if (digest === expected) continue;
    if (!download)
      throw new Error(
        `Kokoro model ${digest ? "SHA-256 mismatch" : "missing"} at ${path}. Download with KOKORO_CACHE="${folder}" pnpm test:voice ${dtype}`,
      );
    await mkdir(dirname(path), { recursive: true });
    const temp = path + "." + randomUUID();
    try {
      const response = await fetch(
        `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${revision}/${name}`,
        { signal: AbortSignal.timeout(300000) },
      );
      if (!response.ok || !response.body)
        throw new Error(`Kokoro download failed for ${path}: HTTP ${response.status}`);
      await pipeline(response.body, createWriteStream(temp, { flags: "wx" }));
      if ((await fileDigest(temp)) !== expected)
        throw new Error("Kokoro download SHA-256 mismatch for " + path);
      await rename(temp, path);
    } finally {
      await rm(temp, { force: true });
    }
  }
  return folder;
}

/** Fetch only missing or damaged model files and verify each before installation. */
export function downloadKokoro(options: Options = {}) {
  return modelFolder(options, true);
}

// https://github.com/hexgrad/kokoro/blob/main/kokoro.js/src/phonemize.js
// JS lacks Python's inline overrides. Feed the combined phones to generate_from_ids.
async function phones(text: string, voice: string) {
  const { phonemize } = await import("phonemizer");
  const parts = text.split(/(\[[^\]]+\]\(\/[^/\s]+\/\)|[.,!?;:…—]+)/u);
  const result: string[] = [];
  for (const part of parts) {
    if (!part.trim()) continue;
    const ipa = /^\[[^\]]+\]\(\/(.+)\/\)$/u.exec(part);
    if (ipa) result.push(ipa[1]!);
    else if (/^[.,!?;:…—]+$/u.test(part)) result.push(part);
    else {
      const plain = await phonemize(part.trim(), voice.startsWith("a") ? "en-us" : "en");
      result.push(
        plain
          .join(" ")
          .replaceAll("ʲ", "j")
          .replaceAll("r", "ɹ")
          .replaceAll("x", "k")
          .replaceAll("ɬ", "l"),
      );
    }
  }
  return result.join(" ").replace(/ +([.,!?;:…—])/gu, "$1");
}

// https://github.com/hexgrad/kokoro/blob/main/kokoro.js/src/kokoro.js
// The 512-token window includes two boundary tokens. Never silently truncate a line.
function chunks(input: string) {
  const result: string[] = [];
  while (input.length > 510) {
    const space = input.lastIndexOf(" ", 510);
    const end = space > 0 ? space : 510;
    result.push(input.slice(0, end));
    input = input.slice(end).trimStart();
  }
  if (input) result.push(input);
  return result;
}

/** CPU Kokoro with a pinned local model and optional Whisper alignment. */
export class KokoroVoice implements VoiceProvider {
  readonly name = "kokoro";
  readonly supportsPhonemes = true;
  readonly cacheKey: string;
  private model?: Promise<KokoroTTS>;
  constructor(private readonly options: Options = {}) {
    this.cacheKey = [
      this.name,
      "1.2.1",
      revision,
      options.dtype ?? "q8",
      options.transcriber === null ? "estimate" : "auto",
    ].join("/");
  }

  /** Verify the local files and warm the runtime once per provider. */
  async load() {
    this.model ??= modelFolder(this.options, false)
      .then(async (folder) => {
        const { KokoroTTS } = await import("kokoro-js");
        return KokoroTTS.from_pretrained(folder, {
          dtype: this.options.dtype ?? "q8",
          device: "cpu",
        });
      })
      .catch((error: unknown) => {
        this.model = undefined;
        throw error;
      });
    return this.model;
  }

  /** Synthesize one script line, then time the original spelling against the WAV. */
  async synthesize(text: string, voiceId: string, language: Language) {
    if (language !== "en" || KOKORO_VOICES.hi.some((id) => id === voiceId)) {
      throw new Error(
        "Kokoro Hindi and Hinglish unavailable: kokoro-js 1.2.1 registers only English voices and phonemizer 1.2.1 rejects hi",
      );
    }
    const voice = KOKORO_VOICES.en.find((id) => id === voiceId);
    if (!voice) throw new Error("Unknown Kokoro voice " + voiceId);
    const model = await this.load();
    const parts: Buffer[] = [];
    for (const chunk of chunks(await phones(text, voiceId))) {
      const { input_ids } = model.tokenizer(chunk, { truncation: false }) as {
        input_ids: Parameters<KokoroTTS["generate_from_ids"]>[0];
      };
      const { audio } = await model.generate_from_ids(input_ids, { voice });
      const pcm = Buffer.alloc(audio.length * 2);
      for (let i = 0; i < audio.length; i++)
        pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(audio[i]! * 32768))), i * 2);
      parts.push(pcm);
    }
    if (!parts.length) throw new Error("Kokoro received no speakable text");
    return timeVoice(
      wav(Buffer.concat(parts)),
      withoutPhones(text).trim().replace(/\s+/gu, " "),
      language,
      this.options.transcriber,
    );
  }
}
