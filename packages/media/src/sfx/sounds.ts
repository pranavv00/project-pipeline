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

// Damped modes of a struck surface, with a shorter burst at contact.
function strike(t: number, hz: number, decay: number, noise: number) {
  if (t < 0) return 0;
  return (
    Math.exp(-1.55 * decay * t) *
      (wave(hz * t) +
        0.52 * wave(2.41 * hz * t) +
        0.4 * wave(3.73 * hz * t) +
        0.36 * wave(0.82 * hz * t)) +
    1.65 * Math.exp(-174 * t) * noise
  );
}

// Low, diffuse knock shared by pieces resting on the same wooden board.
function board(t: number, air: number) {
  if (t < 0) return 0;
  return (
    Math.exp(-51 * t) * (wave(285 * t) + 0.63 * wave(443 * t) + 0.38 * wave(795 * t) + 1.9 * air)
  );
}

function shutter(phase: number, noise: number, air: number) {
  const tooth = (phase % 1) / 24;
  return (
    strike(tooth, 470, 145, noise) +
    0.48 * strike(tooth - 0.012, 1190, 190, noise) +
    0.38 * wave(phase * 4) +
    0.6 * air
  );
}

const ratchet = (turns: number, hz: number, n: number) =>
  strike((turns % 1) / 27, hz, 206, 1.8 * n) * (0.75 + 0.25 * wave(turns / 4));

const pulse = (t: number, hz: number, air: number) =>
  t < 0
    ? 0
    : (1 - Math.exp(-190 * t)) *
      Math.exp(-21 * t) *
      (wave(hz * t + 0.4 * (1 - Math.exp(-60 * t))) + 0.45 * air);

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
  // Manual key: lever, type slug hitting the platen, then spring rebound.
  "typewriter-key": [
    175,
    (t, n) =>
      0.65 * strike(t, 1180, 120, 1.4 * n) +
      strike(t - 0.016, 365, 49, 2 * n) +
      0.56 * strike(t - 0.017, 2070, 62, n) +
      0.48 * strike(t - 0.058, 810, 76, n) +
      0.21 * strike(t - 0.081, 1460, 41, n) +
      0.15 * bell(t - 0.019, 2230),
  ],
  // Margin bell over a slowing rack, stopped by a heavy latch.
  "carriage-return": [
    850,
    (t, n) =>
      1.23 * bell(t, 1730) +
      (t < 0.42 ? 0.39 * ratchet(62 * t - 23 * t * t, 1200, n) : strike(t - 0.42, 236, 49, n)),
  ],
  // Terminal key: plastic dome bottoming out and a muted release.
  "terminal-key": [
    105,
    (t, _, a) => strike(t, 620, 125, 3 * a) + 0.32 * strike(t - 0.037, 1120, 155, a),
  ],
  // Projector clutch engages, accelerating to 24 frames per second in half a second.
  "projector-start": [
    1000,
    (t, n, a) =>
      strike(t, 250, 36, n) + Math.min(1, 2 * t) * shutter(t < 0.5 ? 24 * t * t : 24 * t - 6, n, a),
  ],
  // Projector: one second of twin shutter taps with drive hum and fan wash.
  "projector-loop": [1000, (t, n, a) => shutter(24 * t, n, a)],
  // Relay: bright armature snap with two progressively smaller contact bounces.
  "relay-click": [
    110,
    (t, n) =>
      strike(t, 1710, 107, n) +
      0.67 * strike(t - 0.009, 780, 87, n) +
      0.29 * strike(t - 0.015, 2680, 158, n),
  ],
  // Gear: unevenly loaded brass teeth slow down and lock.
  "gear-turn": [
    540,
    (t, n) =>
      t < 0.44
        ? ratchet(30 * t - 24 * t * t, 610, n) + 0.23 * wave(162 * t - 130 * t * t)
        : strike(t - 0.44, 320, 50, n),
  ],
  // Tape: pawl lift, friction through the guide, then detent.
  "tape-step": [
    190,
    (t, n, a) =>
      0.6 * strike(t, 1240, 104, n) +
      1.5 * sweep(t, 0.046, a) * Math.exp(-22 * t) +
      strike(t - 0.083, 514, 71, n),
  ],
  // Go: hard stone contact rings above two hollow board modes.
  "go-stone": [
    260,
    (t, n, a) =>
      strike(t, 2680, 181, n) + 0.58 * strike(t - 0.001, 1205, 104, n) + 1.05 * board(t - 0.001, a),
  ],
  // Chess: a felt scrape into a weighty wooden base rocking onto the board.
  "chess-piece": [
    300,
    (t, _, a) =>
      0.5 * sweep(t, 0.064, a) +
      board(t - 0.088, a) +
      strike(t - 0.088, 182, 34, a) +
      0.39 * strike(t - 0.109, 460, 70, a),
  ],
  // Checker: a light plastic rim skips once before settling flat.
  checker: [
    145,
    (t, n, a) =>
      strike(t, 1130, 105, n) + 0.65 * strike(t - 0.026, 1480, 90, n) + 0.48 * board(t - 0.026, a),
  ],
  // TV snow: line buzz and broadband hiss chopped by a rolling interference band.
  "static-burst": [
    325,
    (t, n, a) => (n + 0.45 * a + 0.14 * wave(100 * t)) * (0.73 + 0.27 * wave(17 * t)),
  ],
  // Heart: two muffled pressure pulses of different pitch and weight.
  heartbeat: [530, (t, _, a) => pulse(t, 57, a) + 0.72 * pulse(t - 0.196, 73, a)],
  // Boom: swept sub-bass with an octave tail and a distant air reflection.
  "deep-boom": [
    2350,
    (t, _, a) =>
      thump(t) +
      Math.exp(-2.7 * t) * (0.69 * wave(37 * t) + 0.43 * wave(74.3 * t) + 0.55 * a) +
      0.34 * sweep(t, 0.18, a),
  ],
  // Rewind: rising capstan whine and speeding spool chatter brake to a stop.
  rewind: [
    920,
    (t, n, a) =>
      t < 0.79
        ? (0.15 * wave(410 * t + 580 * t * t + 0.26 * wave(28 * t)) +
            0.12 * wave(216 * t + 288 * t * t + 0.42 * wave(19 * t)) +
            a +
            0.18 * ratchet(19 * t + 54 * t * t, 1510, n)) *
          Math.min(1, 30 * (0.79 - t))
        : strike(t - 0.79, 310, 60, n),
  ],
  // Ruler: a sliding edge crosses graduations, slowing towards the marker.
  "ruler-slide": [
    540,
    (t, n, a) =>
      t < 0.45
        ? 0.22 * ratchet(58 * t - 53 * t * t, 1890, n) + sweep(t, 0.18, a)
        : strike(t - 0.45, 910, 70, n),
  ],
  // Desk bell: beating inharmonic modes and a short hammer knock.
  bell: [
    1900,
    (t, n) =>
      bell(t, 986) +
      0.54 * bell(t, 992) +
      0.42 * wave(1541 * t) * Math.exp(-8 * t) +
      0.26 * wave(2190 * t) * Math.exp(-3 * t) +
      0.24 * strike(t, 3320, 93, n),
  ],
  // Card arrival: paper rush cut short by a flat slap.
  "card-in": [275, (t, n, a) => sweep(t, 0.14, a + 0.09 * n) + 0.57 * strike(t - 0.15, 352, 83, n)],
  // Card departure: corner flick and a receding trail of air.
  "card-out": [350, (t, n, a) => 0.42 * strike(t, 790, 110, n) + sweep(t, 0.075, a + 0.08 * n)],
  // Frame slip: a chirp stuck in successively shorter buffers.
  "glitch-skip": [
    295,
    (t, n) => {
      const u = t % (t < 0.14 ? 0.067 : 0.029);
      return Math.exp(-65 * u) * (wave(820 * u - 7100 * u * u) + 0.28 * n);
    },
  ],
  // Data tear: gated static between two bands of stepped oscillator pitches.
  "glitch-tear": [
    245,
    (t, n) =>
      (Math.floor(t * 49) % 3 === 0 ? n : wave((160 + 95 * (Math.floor(t * 87) % 7)) * t)) *
      Math.exp(-6 * t),
  ],
  // Stamp: pad compression under a sharp handle knock.
  stamp: [280, (t, n, a) => strike(t, 160, 35, 1.6 * a) + 0.5 * strike(t - 0.008, 770, 78, n)],
  // Page: two waves of rustling fibres with a small crease at the turn.
  "page-turn": [
    630,
    (t, n, a) =>
      sweep(t, 0.14, a + 0.16 * n) +
      0.72 * sweep(t, 0.35, a + 0.12 * n) +
      0.26 * strike(t - 0.21, 1480, 121, n),
  ],
  // Counter: a run of detents followed by the last digit locking.
  "counter-roll": [
    445,
    (t, n) =>
      t < 0.34 ? 0.35 * ratchet(41 * t - 34 * t * t, 1440, n) : strike(t - 0.34, 690, 70, n),
  ],
} satisfies Record<string, Recipe>;

export type SfxName = keyof typeof sounds;
export const soundNames = Object.keys(sounds) as SfxName[];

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
  // Sync sustained mechanical sounds to engagement, before the motor reaches speed.
  if (sound === "projector-start" || sound === "projector-loop") return { samples, peak: 96 };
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
