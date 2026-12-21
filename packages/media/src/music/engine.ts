import { ScorePlan, type ScoreSegment } from "@studio/core/score";
import type { SpeechSpan } from "../sfx";
import { arrange } from "./arrange";
import { play, randomStream, rate } from "./instruments";
import { scoreStyles } from "./styles";

const framesPerMs = rate / 1000;

/** Synthesise interleaved stereo before room acoustics or timeline automation. */
export function synthesizeChapter(segment: ScoreSegment, seed: number) {
  const samples = new Float32Array(segment.durationMs * framesPerMs * 2);
  const noise = randomStream(seed ^ 0x4e41564e);
  for (const note of arrange(segment, seed).notes) play(samples, note, noise);
  const style = scoreStyles[segment.style];
  let left = 0,
    right = 0;
  let alpha = 0;
  for (let i = 0; i < samples.length; i += 2) {
    if (i % (framesPerMs * 2) === 0) {
      const t = i / (2 * rate);
      const cutoff = style.filterHz * (0.7 + 0.29 * Math.sin(t * style.filterRate));
      alpha = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
    }
    left += alpha * (samples[i]! - left);
    right += alpha * (samples[i + 1]! - right);
    samples[i] = left;
    samples[i + 1] = right;
  }
  return samples;
}

function multiply(samples: Float32Array, i: number, gain: number) {
  samples[i] = samples[i]! * gain;
  samples[i + 1] = samples[i + 1]! * gain;
}

/** Yield chapter offsets and apply boundary swells and boom rests to each rendered chapter. */
export function* scoreChapters(plan: ScorePlan) {
  let startMs = 0;
  const booms: number[] = [];
  const chapters = plan.segments.map((segment) => {
    const start = startMs;
    startMs += segment.durationMs;
    for (const hit of segment.hits) {
      if (hit.cue === "boom") booms.push(start + hit.atMs);
    }
    return { segment, startMs: start };
  });
  for (const [index, { segment, startMs }] of chapters.entries()) {
    const last = index === chapters.length - 1;
    yield {
      segment,
      startMs,
      seed: plan.seed + index,
      shape: (samples: Float32Array) => {
        shapeChapter(samples, last, startMs, booms);
      },
    };
  }
}

function shapeChapter(
  samples: Float32Array,
  last: boolean,
  startMs: number,
  booms: readonly number[],
) {
  const frames = samples.length / 2;
  for (let i = 0; i < frames; i++) {
    const remaining = (frames - 1 - i) / rate;
    const swell = last ? 1 : 1 + 0.68 * Math.max(0, 1 - remaining / 2.8) ** 2;
    const fade = Math.min(1, i / (10 * framesPerMs), remaining / (last ? 0.5 : 0.055));
    multiply(samples, 2 * i, fade * swell);
  }
  for (const boom of booms) {
    const at = (boom - startMs) * framesPerMs;
    // The 100 ms fade leads into a 200 ms rest, even across a chapter boundary.
    for (let i = Math.max(0, at - 300 * framesPerMs); i < Math.min(at, frames); i++) {
      multiply(samples, 2 * i, Math.max(0, (at - i - 200 * framesPerMs) / (100 * framesPerMs)));
    }
    for (let i = Math.max(0, at); i < Math.min(at + 2 * framesPerMs, frames); i++) {
      multiply(samples, 2 * i, (i - at) / (2 * framesPerMs));
    }
  }
}

/** Render the dry score in memory at 48 kHz, left then right. */
export function renderScore(input: ScorePlan) {
  const plan = ScorePlan.parse(input);
  const durationMs = plan.segments.reduce((total, segment) => total + segment.durationMs, 0);
  const samples = new Float32Array(durationMs * framesPerMs * 2);
  for (const { segment, startMs, seed, shape } of scoreChapters(plan)) {
    const chapter = synthesizeChapter(segment, seed);
    shape(chapter);
    samples.set(chapter, startMs * framesPerMs * 2);
  }
  return samples;
}

/** Prepare word-time automation that can be applied to successive chapters on the film clock. */
export function scoreDucking(words: readonly SpeechSpan[]) {
  const spans: SpeechSpan[] = [];
  for (const { startMs, endMs } of [...words].sort((a, b) => a.startMs - b.startMs)) {
    if (!(startMs >= 0 && endMs > startMs && Number.isFinite(endMs)))
      throw new Error("Invalid word timing");
    const last = spans.at(-1);
    if (last && startMs <= last.endMs) last.endMs = Math.max(endMs, last.endMs);
    else spans.push({ startMs, endMs });
  }
  return (samples: Float32Array, startMs: number) => {
    if (!spans.length) return;
    let next = 0;
    for (let i = 0; i < samples.length; i += 2) {
      const ms = startMs + i / (2 * framesPerMs);
      while (next < spans.length && spans[next]!.endMs < ms) next++;
      const attack = ((spans[next]?.startMs ?? Infinity) - ms) / 80;
      const release = (ms - (spans[next - 1]?.endMs ?? -Infinity)) / 400;
      const depth = 1 - Math.min(1, Math.max(0, Math.min(attack, release)));
      if (depth > 0) multiply(samples, i, 10 ** ((-12 * depth) / 20));
    }
  };
}

/** Duck stereo PCM in place with 80 ms attacks and 400 ms releases. */
export function duckMusic(samples: Float32Array, words: readonly SpeechSpan[]) {
  scoreDucking(words)(samples, 0);
}
