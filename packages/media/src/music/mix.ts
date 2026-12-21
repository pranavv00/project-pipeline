import { ScorePlan } from "@studio/core/score";
import { appendFile, copyFile, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ffmpeg, temporary } from "../ffmpeg/run";
import { mixLimits, type SpeechSpan } from "../sfx";
import { scoreChapters, scoreDucking, synthesizeChapter } from "./engine";
import { randomStream, rate } from "./instruments";
import { scoreStyles } from "./styles";

const stereo = ["-f", "f32le", "-ar", String(rate), "-ac", "2"];

// Include the direct path in the impulse. Independent diffuse tails widen the room.
// https://ffmpeg.org/ffmpeg-filters.html#afir
function impulse(seconds: number, seed: number) {
  const samples = new Float32Array(Math.round(seconds * rate) * 2);
  const random = randomStream(seed);
  samples[0] = samples[1] = 1;
  const level = Math.min(0.24, seconds * 0.24) * Math.sqrt((42 / samples.length) * 2);
  for (let i = 1152; i < samples.length; i++)
    samples[i] = (2 * random() - 1) * level * Math.exp((-7 * (i - 1152)) / samples.length);
  return samples;
}

/** Generate a stereo music bus for the film mixer, including the room and optional narration dips. */
export class ScoreEngine {
  readonly licence = "made in-house";

  /** Write the 48 kHz stereo WAV with optional ducking on the film clock. */
  async generate(input: ScorePlan, output: string, words: readonly SpeechSpan[] = []) {
    const plan = ScorePlan.parse(input);
    const duck = scoreDucking(words);
    const { stdout } = await ffmpeg(["-h", "filter=afir"]);
    // Older FFmpeg releases spell IR normalization "gtype".
    const normalization = /\birnorm\s+</.test(stdout) ? "irnorm=-1" : "gtype=none";
    await temporary(async (dir) => {
      const dry = join(dir, "dry.f32");
      const ir = join(dir, "ir.f32");
      const wet = join(dir, "wet.f32");
      const bus = join(dir, "bus.f32");
      for (const { segment, startMs, seed, shape } of scoreChapters(plan)) {
        await writeFile(dry, synthesizeChapter(segment, seed));
        await writeFile(ir, impulse(scoreStyles[segment.style].reverbSeconds, seed));
        await ffmpeg([
          ...stereo,
          "-i",
          dry,
          ...stereo,
          "-i",
          ir,
          "-filter_complex",
          "[0:a][1:a]afir=" + normalization + ":minp=1024",
          ...stereo,
          wet,
        ]);
        const bytes = await readFile(wet);
        const expectedBytes =
          (segment.durationMs * rate * 2 * Float32Array.BYTES_PER_ELEMENT) / 1000;
        if (bytes.length !== expectedBytes) throw new Error("Reverb changed chapter duration");
        const samples = new Float32Array(
          bytes.buffer,
          bytes.byteOffset,
          bytes.length / Float32Array.BYTES_PER_ELEMENT,
        );
        shape(samples);
        duck(samples, startMs);
        await appendFile(bus, samples);
      }
      await ffmpeg([...stereo, "-i", bus, "-c:a", "pcm_f32le", resolve(output)]);
    });
  }
}

// Keep a little headroom for resampling the limiter output back to 48 kHz.
// https://ffmpeg.org/ffmpeg-filters.html#loudnorm
const target =
  "loudnorm=I=" + mixLimits.targetLufs + ":TP=" + (mixLimits.truePeakDbtp - 1.3) + ":LRA=11";
async function measure(file: string) {
  const { stderr } = await ffmpeg([
    "-i",
    file,
    "-af",
    target + ":print_format=json",
    "-f",
    "null",
    "-",
  ]);
  const report = stderr.match(/\{\s*"input_i"[^}]*\}/)?.[0];
  if (!report) throw new Error("Missing loudnorm measurements");
  const stats = JSON.parse(report) as Record<string, string>;
  const values = [
    stats.input_i,
    stats.input_tp,
    stats.input_lra,
    stats.input_thresh,
    stats.target_offset,
  ].map(Number);
  if (!values.every(Number.isFinite)) throw new Error("Cannot master silent or too short audio");
  const [lufs, truePeakDbtp, lra, threshold, offset] = values;
  return { lufs: lufs!, truePeakDbtp: truePeakDbtp!, lra, threshold, offset };
}

/** Master a completed mix in two passes and deliver only a remeasured, compliant WAV. */
export function masterScore(input: string, output: string) {
  return temporary(async (dir) => {
    const file = join(dir, "master.wav");
    const first = await measure(resolve(input));
    const filter =
      target +
      ":measured_I=" +
      first.lufs +
      ":measured_TP=" +
      first.truePeakDbtp +
      ":measured_LRA=" +
      first.lra +
      ":measured_thresh=" +
      first.threshold +
      ":offset=" +
      first.offset +
      ":linear=true";
    await ffmpeg([
      "-i",
      resolve(input),
      "-af",
      filter,
      "-ar",
      String(rate),
      "-ac",
      "2",
      "-c:a",
      "pcm_s24le",
      file,
    ]);
    const { lufs, truePeakDbtp } = await measure(file);
    if (
      Math.abs(lufs - mixLimits.targetLufs) > mixLimits.toleranceLu ||
      truePeakDbtp > mixLimits.truePeakDbtp
    )
      throw new Error("Master outside mix limits: " + lufs + " LUFS, " + truePeakDbtp + " dBTP");
    await copyFile(file, output);
    return { lufs, truePeakDbtp };
  });
}
