export const rate = 48000;
const tau = 2 * Math.PI;
const sin = Math.sin;
// Attack, decay, sustain level, release. Durations in seconds.
const envelopes = {
  pluck: [0.002, 0.22, 0.54, 0.14],
  organ: [0.045, 0.32, 0.81, 0.28],
  piano: [0.006, 0.55, 0.26, 0.42],
  bell: [0.005, 0.86, 0.12, 0.75],
  pad: [0.52, 0.94, 0.73, 0.78],
  bass: [0.018, 0.32, 0.67, 0.16],
  kick: [0.002, 0.13, 0.04, 0.055],
  snare: [0.002, 0.11, 0.05, 0.05],
  hat: [0.001, 0.05, 0.02, 0.035],
} as const;
export interface Note {
  instrument: keyof typeof envelopes;
  midi: number;
  start: number;
  duration: number;
  velocity: number;
  pan: number;
}

/** Local random stream so concurrent renders cannot affect one another. */
export function randomStream(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

// Karplus-Strong. The averaging filter adds half a sample of delay.
// https://ccrma.stanford.edu/~jos/pasp/Karplus_Strong_Algorithm.html
function stringVoice(hz: number, noise: () => number) {
  const line = Float32Array.from({ length: Math.round(rate / hz - 0.5) }, noise);
  const mean = line.reduce((a, b) => a + b, 0) / line.length;
  // Shape the excitation toward the fundamental so a short pluck still has a clear pitch.
  for (let i = 0; i < line.length; i++) {
    const phase = (tau * i) / line.length;
    line[i] =
      0.48 * (line[i]! - mean) + 0.42 * sin(phase) + 0.18 * sin(2 * phase) + 0.12 * sin(3 * phase);
  }
  let p = 0,
    previous = line.at(-1)!;
  return () => {
    const x = line[p]!;
    line[p] = 0.498 * (x + previous);
    previous = x;
    p = (p + 1) % line.length;
    return x * 1.65;
  };
}

function oscillator(note: Note, random: () => number) {
  const hz = 440 * 2 ** ((note.midi - 69) / 12);
  const w = tau * hz;
  const noise = () => 2 * random() - 1;
  let low = 0;
  switch (note.instrument) {
    case "pluck":
      return stringVoice(hz, noise);
    case "organ":
      return (t: number) => {
        const p = w * (t + 0.00055 * sin(4 * t) + 0.00005 * sin(37 * t));
        return (0.72 * sin(p) + 0.22 * sin(2 * p) + 0.12 * sin(3 * p)) * (0.9 + 0.1 * sin(29 * t));
      };
    case "piano":
      return (t: number) => sin(w * t + 1.7 * Math.exp(-6 * t) * sin(2 * w * t));
    case "bell":
      return (t: number) => sin(w * t + 2.3 * Math.exp(-3 * t) * sin(3.52 * w * t));
    case "pad":
      return (t: number) => {
        const saw = ((t * hz * 0.997) % 1) + ((t * hz * 1.003) % 1) - 1;
        low += (saw - low) * (0.045 + 0.14 * (1 - Math.exp(-t)) * Math.exp(-0.23 * t));
        return low;
      };
    case "bass":
      return (t: number) => sin(w * t);
    case "kick":
      return (t: number) =>
        sin(tau * (52 * t + 2.4 * (1 - Math.exp(-48 * t)))) + 0.22 * noise() * Math.exp(-160 * t);
    case "snare":
      return (t: number) => noise() * 0.75 + 0.32 * sin(tau * 182 * t);
    case "hat":
      return () => {
        const x = noise();
        const high = x - low;
        low = x;
        return high;
      };
  }
}

/** Add one panned voice, releasing from the level reached at note-off. */
export function play(samples: Float32Array, note: Note, random: () => number) {
  const voice = oscillator(note, random);
  const [attack, decay, sustain, release] = envelopes[note.instrument];
  const left = note.velocity * Math.sqrt((1 - note.pan) / 2);
  const right = note.velocity * Math.sqrt((1 + note.pan) / 2);
  const start = Math.round(note.start * rate);
  const count = Math.min(samples.length / 2 - start, Math.ceil((note.duration + release) * rate));
  for (let i = 0; i < count; i++) {
    const t = i / rate;
    const held = Math.min(t, note.duration);
    const level =
      held < attack
        ? held / attack
        : Math.max(sustain, 1 - ((held - attack) * (1 - sustain)) / decay);
    const x = voice(t) * level * (1 - (t - held) / release);
    const offset = (start + i) * 2;
    samples[offset] = samples[offset]! + x * left;
    samples[offset + 1] = samples[offset + 1]! + x * right;
  }
}
