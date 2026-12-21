import type { ScoreSegment } from "@studio/core/score";

export const modes = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
};

interface Style {
  mode: keyof typeof modes;
  tonic: number;
  // Zero-based scale degrees, one chord per bar.
  progressions: number[][];
  tempo: [number, number];
  chord: "organ" | "piano" | "pad" | "pluck";
  lead: "pluck" | "piano" | "bell";
  drums: boolean;
  density: number;
  filterHz: number;
  filterRate: number;
  reverbSeconds: number;
}

export const scoreStyles: Record<ScoreSegment["style"], Style> = {
  baroque_pluck: {
    mode: "minor",
    tonic: 62,
    progressions: [
      [0, 4, 5, 2, 3, 0, 3, 4],
      [0, 3, 6, 2, 5, 1, 4, 0],
    ],
    tempo: [92, 112],
    chord: "pluck",
    lead: "pluck",
    drums: false,
    density: 0.95,
    filterHz: 8500,
    filterRate: 0.79,
    reverbSeconds: 0.18,
  },
  tape_fifties: {
    mode: "major",
    tonic: 58,
    progressions: [
      [0, 5, 1, 4],
      [0, 2, 3, 4],
    ],
    tempo: [68, 84],
    chord: "organ",
    lead: "piano",
    drums: true,
    density: 0.42,
    filterHz: 2650,
    filterRate: 0.56,
    reverbSeconds: 0.65,
  },
  terminal_pulse: {
    mode: "dorian",
    tonic: 57,
    progressions: [
      [0, 0, 3, 6],
      [0, 2, 6, 3],
    ],
    tempo: [108, 126],
    chord: "piano",
    lead: "pluck",
    drums: true,
    density: 0.8,
    filterHz: 4800,
    filterRate: 1.1,
    reverbSeconds: 0.34,
  },
  winter_drone: {
    mode: "minor",
    tonic: 59,
    progressions: [
      [0, 0, 5, 5, 3, 3, 0, 0],
      [0, 5, 2, 6],
    ],
    tempo: [45, 56],
    chord: "pad",
    lead: "bell",
    drums: false,
    density: 0.12,
    filterHz: 1250,
    filterRate: 0.23,
    reverbSeconds: 2.4,
  },
  fm_eighties: {
    mode: "dorian",
    tonic: 60,
    progressions: [
      [0, 6, 3, 3],
      [0, 2, 3, 6],
    ],
    tempo: [94, 113],
    chord: "pad",
    lead: "piano",
    drums: true,
    density: 0.75,
    filterHz: 6400,
    filterRate: 0.86,
    reverbSeconds: 1,
  },
  neural_ambient: {
    mode: "lydian",
    tonic: 65,
    progressions: [
      [0, 1, 5, 4],
      [0, 4, 1, 0],
    ],
    tempo: [56, 72],
    chord: "pad",
    lead: "bell",
    drums: false,
    density: 0.29,
    filterHz: 4400,
    filterRate: 0.28,
    reverbSeconds: 3.3,
  },
  neutral_bed: {
    mode: "major",
    tonic: 60,
    progressions: [
      [0, 4, 5, 3],
      [0, 5, 3, 4],
    ],
    tempo: [76, 92],
    chord: "piano",
    lead: "bell",
    drums: false,
    density: 0.32,
    filterHz: 3000,
    filterRate: 0.54,
    reverbSeconds: 0.85,
  },
};
