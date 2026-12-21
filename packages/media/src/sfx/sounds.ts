export const rate = 48000;
const wave = (cycles: number) => Math.sin(2 * Math.PI * cycles);
const bell = (t: number, hz: number) =>
  t < 0 ? 0 : Math.exp(-5 * t) * (wave(hz * t) + 0.28 * wave(hz * 2.73 * t));
const key = (t: number, noise: number) =>
  Math.exp(-65 * t) * (noise + wave(730 * t) + 0.5 * wave(1800 * t));
const sweep = (t: number, peak: number, noise: number) =>
  noise * Math.exp(-Math.abs(t - peak) * (t < peak ? 4 / peak : 9));
const thump = (t: number) => Math.exp(-6 * t) * wave(48 * t + 3 * (1 - Math.exp(-40 * t)));
const glitch = (t: number, step: number) =>
  Math.floor(t * step) % 3 === 1 ? 0 : Math.sign(wave(t * step * 11)) * wave(t * step * 5);

type Recipe = [durationMs: number, sample: (t: number, noise: number, air: number) => number];
const sounds = {
  // Cut or card: a rubbery upward pitch bend.
  pop: [720, (t) => Math.exp(-13 * t) * wave(250 * t + 600 * t * t)],
  // Counter tick: a hard, bright double resonance.
  click: [366, (t, n) => Math.exp(-95 * t) * (wave(2300 * t) + wave(3350 * t) + n)],
  // Question: a lower, rounded wooden tick.
  "click-soft": [366, (t) => Math.exp(-70 * t) * (wave(960 * t) + 0.4 * wave(1520 * t))],
  // Large move: a broad rush of low-pass noise.
  whoosh: [950, (t, _, air) => sweep(t, 0.32, air)],
  // Quick move: a tighter, brighter rush.
  "whoosh-short": [575, (t, n, air) => sweep(t, 0.162, air + 0.12 * n)],
  // Long transition: wind builds over a rising low tone.
  "whoosh-cinematic": [3400, (t, _, air) => sweep(t, 2.5, air + 0.15 * wave(58 * t + 18 * t * t))],
  // Punch word: a falling drum pitch.
  "impact-bass-1": [850, thump],
  // Problem build: a reverse drum into a bass hit.
  "impact-bass-2": [2850, (t) => thump(Math.abs(t - 1.986) * (t < 1.986 ? 0.32 : 1))],
  // Reveal setup: accelerating pitch and filtered air.
  riser: [3950, (t, _, air) => sweep(t, 3.472, air + 0.45 * wave(120 * t + 110 * t * t))],
  // Success: staggered high bells.
  sparkle: [1800, (t) => bell(t, 1320) + bell(t - 0.095, 1661) + bell(t - 0.19, 1976)],
  // Text entry: a short irregular sequence of key taps.
  typing: [
    1100,
    (t, n) =>
      t < 0.454 ? 0 : key((t - 0.454) % 0.147, n) + key((t - 0.454 + 0.06) % 0.147, n) * 0.5,
  ],
  // Single character: noise and two damped resonances.
  "key-press": [160, key],
  // Alert: a ringing fifth.
  chime: [1200, (t) => bell(t, 660) + bell(t, 990)],
  // Marker: a single high bell.
  ping: [650, (t) => bell(t, 1480) * Math.exp(-4 * t)],
  // Message: a rising two-note bell.
  notification: [1050, (t) => bell(t, 740) + bell(t - 0.14, 988)],
  // Denied action: a descending buzz.
  error: [440, (t) => Math.exp(-4 * t) * Math.tanh(3 * wave(330 * t - 220 * t * t))],
  // Signal loss: gated square-wave bursts.
  "glitch-1": [220, (t) => glitch(t, 61)],
  // Broken image: a faster stutter with static.
  "glitch-2": [280, (t, n) => glitch(t, 97) * (1 + n)],
  // System failure: a slowing digital chatter.
  "glitch-3": [380, (t) => glitch(t - t * t, 130)],
} satisfies Record<string, Recipe>;

export type SfxName = keyof typeof sounds;

/** Build a repeatable mono effect and locate its actual transient for picture sync. */
export function synthesize(sound: SfxName) {
  const [ms, sample] = sounds[sound];
  const samples = new Float32Array(ms * 48);
  let seed = 73,
    air = 0,
    peak = 0;
  for (let i = 0; i < samples.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    air += 0.09 * (noise - air);
    const fade = Math.min(1, i / 96, (samples.length - 1 - i) / 1440);
    samples[i] = sample(i / rate, noise, air) * fade;
    if (Math.abs(samples[i]!) > Math.abs(samples[peak]!)) peak = i;
  }
  const scale = 0.32 / Math.abs(samples[peak]!);
  for (let i = 0; i < samples.length; i++) samples[i] = samples[i]! * scale;
  // For typing, sync the first keystroke even if a later strike is stronger.
  return { samples, peak: sound === "typing" ? 454 * 48 : peak };
}

/** Encode PCM16 without silently saturating out-of-range samples. */
export function pcmWave(samples: Float32Array, channels: 1 | 2) {
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * channels * 2, 28);
  wav.writeUInt16LE(channels * 2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.round(samples[i]! * 32768);
    if (!Number.isFinite(value) || value <= -32768 || value >= 32767)
      throw new Error("Clipped sample in mix");
    wav.writeInt16LE(value, 44 + i * 2);
  }
  return wav;
}

/** Return the complete 48 kHz mono WAV for one effect. */
export function effectWav(sound: SfxName) {
  return pcmWave(synthesize(sound).samples, 1);
}
