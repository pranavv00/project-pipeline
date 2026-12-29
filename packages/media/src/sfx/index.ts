import { TARGET_LUFS } from "@studio/core";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ffmpeg, temporary } from "../ffmpeg/run";
import { scheduleEffects, type SfxCue, type SpeechSpan } from "./cues";
import { synthesize, pcmWave, rate } from "./sounds";

export { pictureSounds, type SfxCue, type SpeechSpan } from "./cues";
export { effectWav, type SfxName } from "./sounds";

export const mixLimits = {
  targetLufs: TARGET_LUFS,
  toleranceLu: 1,
  truePeakDbtp: -1.5,
  minEffectDbfs: -48,
  maxEffectPeak: 0.5,
} as const;

export interface ReelMix {
  voice: string;
  /** Edited word times. Supply an empty list only for material without words. */
  words: readonly SpeechSpan[];
  cues: readonly SfxCue[];
  music?: string;
  output: string;
}

const amplitude = (db: number) => 10 ** (db / 20);
const stereo = ["-ar", String(rate), "-ac", "2", "-f", "f32le"];

// Read the input measurements, never the normalized preview.
// https://ffmpeg.org/ffmpeg-filters.html#loudnorm
async function meter(file: string, raw = false) {
  const { stderr } = await ffmpeg([
    ...(raw ? stereo : []),
    "-i",
    file,
    "-af",
    "loudnorm=print_format=json",
    "-f",
    "null",
    "-",
  ]);
  const report = stderr.match(/\{\s*"input_i"[^}]*\}/)?.[0];
  if (!report) throw new Error("Missing loudness measurement");
  const stats = JSON.parse(report) as Record<string, string>;
  const lufs = Number(stats.input_i),
    truePeakDbtp = Number(stats.input_tp);
  if (!Number.isFinite(lufs) || !Number.isFinite(truePeakDbtp))
    throw new Error("Cannot measure silent or too short audio");
  return { lufs, truePeakDbtp };
}

async function decode(file: string, raw: string, target: number) {
  await ffmpeg(["-i", resolve(file), "-map", "0:a:0", ...stereo, raw]);
  const { lufs } = await meter(raw, true);
  const bytes = await readFile(raw);
  const samples = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  const gain = amplitude(target - lufs);
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i]! * gain;
    // Reserve transient headroom independently on each source before adding effects.
    const excess = Math.abs(x) - 0.45;
    samples[i] = excess <= 0 ? x : Math.sign(x) * (0.45 + 0.15 * Math.tanh(excess / 0.15));
  }
  return samples;
}

// Music is calibrated to -20 LUFS in gaps. Ramp down 8 dB before speech and back over 300 ms.
function addMusic(base: Float32Array, music: Float32Array, words: readonly SpeechSpan[]) {
  const frames = Math.min(base.length, music.length) / 2;
  let next = 0;
  for (let i = 0; i < frames; i++) {
    const ms = i / 48;
    while (next < words.length && words[next]!.endMs < ms) next++;
    const gap = Math.min(
      (words[next]?.startMs ?? Infinity) - ms,
      ms - (words[next - 1]?.endMs ?? -Infinity),
    );
    const fade = Math.min(1, i / 14400, (frames - 1 - i) / 14400);
    const gain = fade * amplitude(-8 * Math.max(0, Math.min(1, 1 - gap / 300)));
    const left = 2 * i;
    base[left] = base[left]! + music[left]! * gain;
    base[left + 1] = base[left + 1]! + music[left + 1]! * gain;
  }
}

function addEffects(base: Float32Array, placed: ReturnType<typeof scheduleEffects>) {
  const mix = base.slice();
  const cache = new Map<SfxCue["sound"], ReturnType<typeof synthesize>>();
  for (const cue of placed) {
    const effect = cache.get(cue.sound) ?? synthesize(cue.sound);
    cache.set(cue.sound, effect);
    const start = Math.round(cue.hitMs * 48) - effect.peak;
    const end = Math.min(effect.samples.length, mix.length / 2 - start);
    for (let i = Math.max(0, -start); i < end; i++) {
      const frame = i + start;
      const fade = Math.min(1, frame / 96, (mix.length / 2 - 1 - frame) / 240);
      const value = effect.samples[i]! * cue.gain * fade;
      mix[frame * 2] = mix[frame * 2]! + value;
      mix[frame * 2 + 1] = mix[frame * 2 + 1]! + value;
    }
  }
  return mix;
}

// Null the delivered PCM against the voice + bed at the same master gain.
// A 10 ms RMS window catches short ticks without diluting them over the entire reel.
function inspect(wav: Buffer, base: Float32Array, gain: number) {
  let clippedSamples = 0,
    left = 0,
    right = 0,
    maxPower = 0,
    effectPeak = 0;
  for (let start = 0; start < base.length; start += 960) {
    let energy = 0;
    for (let i = start; i < Math.min(base.length, start + 960); i++) {
      const pcm = wav.readInt16LE(44 + i * 2);
      if (pcm === 32767 || pcm === -32768) clippedSamples++;
      const value = pcm / 32768;
      if (i % 2 === 0) left += value * value;
      else right += value * value;
      const delta = value - base[i]! * gain;
      energy += delta * delta;
      effectPeak = Math.max(effectPeak, Math.abs(delta));
    }
    maxPower = Math.max(maxPower, energy / 960);
  }
  return {
    clippedSamples,
    channelRms: [Math.sqrt((2 * left) / base.length), Math.sqrt((2 * right) / base.length)],
    effectDbfs: maxPower > 0 ? 10 * Math.log10(maxPower) : null,
    effectPeak,
  };
}

/** Write a verified stereo WAV and report the actual hits and post-mix levels. */
export function mixReelAudio({ voice, words, cues, music, output }: ReelMix) {
  return temporary(async (dir) => {
    const raw = join(dir, "track.f32");
    const base = await decode(voice, raw, TARGET_LUFS);
    const durationMs = base.length / 96;
    const spans = [...words].sort((a, b) => a.startMs - b.startMs);
    for (const word of spans) {
      if (!(word.startMs >= 0 && word.endMs > word.startMs && Number.isFinite(word.endMs)))
        throw new Error("Invalid word timing");
    }
    if (music) addMusic(base, await decode(music, raw, -20), spans);
    const placed = scheduleEffects(cues, spans, durationMs);
    const mix = addEffects(base, placed);
    await writeFile(raw, Buffer.from(mix.buffer));
    const initial = await meter(raw, true);
    const gain = amplitude(TARGET_LUFS - initial.lufs);
    // Reject an overpowering effect even if master normalization would hide it.
    for (let i = 0; i < mix.length; i++) {
      if (Math.abs(mix[i]! - base[i]!) > mixLimits.maxEffectPeak)
        throw new Error("Effects too loud before normalization (peak above -6 dBFS)");
      mix[i] = mix[i]! * gain;
    }
    const wav = pcmWave(mix, 2);
    const file = join(dir, "final.wav");
    await writeFile(file, wav);
    const levels = await meter(file);
    const stats = inspect(wav, base, gain);
    if (stats.clippedSamples) throw new Error("Clipped samples in final mix");
    if (stats.channelRms.some((rms) => !(rms > 0)))
      throw new Error("Missing audio in a stereo channel");
    // None may fit between the words. The film is whole without them.
    if (placed.length && (stats.effectDbfs ?? -Infinity) < mixLimits.minEffectDbfs)
      throw new Error("No audible effects in final mix");
    if (stats.effectPeak > mixLimits.maxEffectPeak)
      throw new Error("Effects too loud in final mix (peak above -6 dBFS)");
    if (levels.truePeakDbtp > mixLimits.truePeakDbtp)
      throw new Error(
        `True peak ${levels.truePeakDbtp} dBTP exceeds ${mixLimits.truePeakDbtp} dBTP`,
      );
    if (Math.abs(levels.lufs - TARGET_LUFS) > mixLimits.toleranceLu)
      throw new Error(`Final loudness ${levels.lufs} LUFS outside target`);
    await writeFile(output, wav);
    return {
      output,
      placed,
      dropped: cues.length - placed.length,
      ...levels,
      ...stats,
      effectDbfs: placed.length ? stats.effectDbfs : null,
      effectPeak: placed.length ? stats.effectPeak : 0,
    };
  });
}
