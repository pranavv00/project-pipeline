import type { ScoreSegment } from "@studio/core/score";
import { type Note, randomStream } from "./instruments";
import { modes, scoreStyles } from "./styles";

const energy = {
  sombre: 0.08,
  wonder: 0.32,
  neutral: 0.46,
  hopeful: 0.62,
  tense: 0.82,
  triumphant: 0.96,
};

// Keep common pitches first, then minimise motion among nearby inversions.
function voiceLeading(triad: number[], previous: number[], tonic: number) {
  let best = Infinity,
    voicing = triad;
  for (let inversion = 0; inversion < 3; inversion++) {
    const notes = triad.map((pitch, i) => pitch + (i < inversion ? 12 : 0)).sort((a, b) => a - b);
    for (const shift of [-24, -12, 0]) {
      const candidate = notes.map((n) => n + shift);
      if (candidate[0]! < tonic - 9 || candidate[2]! > tonic + 16) continue;
      const leaving = previous.filter((n) => !candidate.includes(n));
      const arriving = candidate.filter((n) => !previous.includes(n));
      const cost =
        leaving.reduce((sum, n, i) => sum + Math.abs(n - arriving[i]!), 16 * leaving.length) +
        Math.abs(candidate[1]! - tonic - 3) * 0.25;
      if (cost < best) {
        best = cost;
        voicing = candidate;
      }
    }
  }
  return voicing;
}

/** Arrange a chapter in seconds, with exact cue times independent of the beat grid. */
export function arrange(segment: ScoreSegment, seed: number) {
  const random = randomStream(seed);
  const style = scoreStyles[segment.style];
  const pace = energy[segment.mood];
  const [slow, fast] = style.tempo;
  const bpm = Math.round(slow + (fast - slow) * (0.7 * pace + 0.3 * random()));
  const beat = 60 / bpm;
  const mode = modes[style.mode];
  const pitch = (degree: number) => style.tonic + mode[degree % 7]! + 12 * Math.floor(degree / 7);
  const notes: Note[] = [];
  function add(
    instrument: Note["instrument"],
    midi: number,
    start: number,
    duration: number,
    velocity: number,
    pan = 0,
    exact = false,
  ) {
    const note = {
      instrument,
      midi,
      start: Math.max(0, start + (exact ? 0 : (random() - 0.5) * 0.03)),
      duration,
      velocity: velocity * (0.9 + 0.2 * random()),
      pan,
    };
    notes.push(note);
    return note;
  }

  let section = 0;
  let progression: number[] = [];
  let chordIndex = 0;
  let held: Note[] = [];
  let previous: number[] = [];
  let bar = 0;
  let heldBassEnds = 0;
  const length = segment.durationMs / 1000;
  const classical = segment.style === "baroque_pluck";
  const pulse = segment.style === "terminal_pulse";
  const drone = segment.style === "winter_drone";
  for (let start = 0; start < length; start = ++bar * 4 * beat) {
    if (chordIndex === progression.length) {
      chordIndex = 0;
      progression = style.progressions[Math.floor(random() * style.progressions.length)]!;
    }
    const degree = progression[chordIndex++]!;
    const chord = voiceLeading(
      [pitch(degree), pitch(degree + 2), pitch(degree + 4)],
      previous,
      style.tonic,
    );
    previous = chord;
    held = chord.map((midi, i) => {
      const common = held.find((n) => n.midi === midi);
      const duration = beat * (pulse ? 0.8 : 4);
      if (common) {
        common.duration = start + duration - common.start;
        return common;
      }
      return add(
        style.chord,
        midi,
        start,
        duration,
        style.chord === "pad" ? 0.11 : 0.065,
        (i - 1) * 0.54,
      );
    });
    const root = pitch(degree) - (pitch(degree) > 72 ? 36 : 24);
    for (let step = 0; step < 8; step++) {
      const t = start + (step * beat) / 2;
      if (t >= length) break;
      while (t * 1000 >= (segment.sections[section + 1] ?? Infinity)) section++;
      const layer = (section + Math.floor(bar / 8)) % 4;
      const full = layer === 1 || layer === 2;
      if (
        step === 0 ||
        (full && step === 4 && heldBassEnds <= t + beat * 0.25) ||
        (pulse && step % 2 === 0)
      ) {
        const duration = beat * (pulse ? 0.55 : full ? 1.8 : 3.7);
        heldBassEnds = t + duration;
        add("bass", drone ? style.tonic - 24 : root, t, duration, 0.101);
      }
      if (style.drums && full) {
        if (step % 4 === 0) add("kick", 36, t, 0.16, 0.14);
        if (step % 4 === 2 && layer === 2) add("snare", 38, t, 0.12, 0.052, -0.16);
        if (step % 2 === 1) add("hat", 42, t, 0.055, 0.022, 0.46);
      }
      const motif = bar % 2 ? [2, 1, 0, 1, 2, 1, 2, 0] : [0, 1, 2, 1, 0, 2, 1, 2];
      if (classical && step % 2 === 1)
        add("pluck", chord[2 - motif[step]!]! - 12, t, beat * 0.85, 0.088, -0.38);
      if (layer !== 3 && random() < style.density * (0.82 + 0.32 * pace) * (full ? 1 : 0.72)) {
        const midi = chord[motif[step]!]! + (pulse ? 0 : 12);
        add(
          style.lead,
          midi,
          t,
          beat * (style.lead === "bell" ? 1.3 : 0.48),
          style.lead === "bell" ? 0.038 : 0.088,
          0.32,
        );
      }
    }
  }
  for (const hit of segment.hits) {
    const t = hit.atMs / 1000;
    if (hit.cue === "boom") add("kick", 36, t, 0.21, 0.27, 0, true);
    else add(hit.cue === "bell" ? "bell" : "piano", style.tonic + 12, t, 0.65, 0.12, 0, true);
  }
  return { notes, bpm };
}
