import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ScorePlan, type ScoreSegment } from "@studio/core/score";
import { describe, expect, it } from "vitest";
import { ffmpeg, temporary } from "../src/ffmpeg/run";
import { duckMusic, masterScore, renderScore, ScoreEngine, scoreStyles } from "../src/music";
import { arrange } from "../src/music/arrange";
import { modes } from "../src/music/styles";
import { mixLimits } from "../src/sfx";

const chapter: ScoreSegment = {
  style: "baroque_pluck",
  mood: "wonder",
  durationMs: 4000,
  sections: [0, 1000, 2000, 3000],
  hits: [{ atMs: 1800, cue: "boom" }],
};
const plan: ScorePlan = { seed: 1843, segments: [chapter] };
describe("score", () => {
  it("rejects out of range hits and unordered scene starts", () => {
    for (const patch of [
      { sections: [100] },
      { sections: [0, 200, 100] },
      { hits: [{ atMs: 4000, cue: "boom" }] },
    ])
      expect(() => ScorePlan.parse({ ...plan, segments: [{ ...chapter, ...patch }] })).toThrow();
  });
  it("renders repeatably in stereo with a rest before the boom", () => {
    const pcm = renderScore(plan);
    const hash = (x: Float32Array) => createHash("sha256").update(x).digest("hex");
    expect(pcm.length).toBe(4000 * 96);
    expect(pcm.every(Number.isFinite)).toBe(true);
    expect(pcm.some((x, i) => i % 2 === 0 && x !== pcm[i + 1])).toBe(true);
    expect(hash(pcm)).toBe(hash(renderScore(plan)));
    expect(hash(pcm)).not.toBe(hash(renderScore({ ...plan, seed: 28 })));
    expect(pcm.subarray(1600 * 96, 1800 * 96).every((x) => x === 0)).toBe(true);
    expect(pcm.subarray(1800 * 96, 1820 * 96).some((x) => Math.abs(x) > 0.05)).toBe(true);
  });
  for (const style of Object.keys(scoreStyles) as ScoreSegment["style"][]) {
    it(style + " stays in mode and tempo across sections", () => {
      const { tempo, mode, tonic } = scoreStyles[style];
      for (const mood of ["sombre", "neutral", "triumphant"] as const) {
        const { bpm, notes } = arrange({ ...chapter, style, mood, durationMs: 60000 }, 29);
        expect(bpm).toBeGreaterThanOrEqual(tempo[0]);
        expect(bpm).toBeLessThanOrEqual(tempo[1]);
        const pitched = notes.filter((n) => !["kick", "snare", "hat"].includes(n.instrument));
        expect(pitched.length).toBeGreaterThan(10);
        expect(pitched.filter((n) => !modes[mode].includes((n.midi - tonic + 120) % 12))).toEqual(
          [],
        );
      }
    });
  }
  it("holds common tones and changes percussion by section", () => {
    const { notes } = arrange(
      {
        ...chapter,
        style: "tape_fifties",
        durationMs: 20000,
        sections: [0, 5000, 10000, 15000],
        hits: [],
      },
      9,
    );
    expect(notes.some((n) => n.instrument === "organ" && n.duration > 5)).toBe(true);
    const kicks = notes.filter((n) => n.instrument === "kick");
    expect(kicks.length).toBeGreaterThan(0);
    expect(kicks.every((n) => n.start >= 4.985 && n.start < 15.015)).toBe(true);
  });
  it("ducks both channels across overlapping words and restores gaps", () => {
    const pcm = new Float32Array(96 * 2000).fill(1);
    duckMusic(pcm, [
      { startMs: 300, endMs: 450 },
      { startMs: 200, endMs: 500 },
      { startMs: 1250, endMs: 1400 },
    ]);
    for (const [ms, db] of [
      [120, 0],
      [160, -6],
      [200, -12],
      [480, -12],
      [700, -6],
      [900, 0],
      [1250, -12],
      [1800, 0],
    ] as const) {
      for (const channel of [0, 1]) expect(pcm[ms * 96 + channel]).toBeCloseTo(10 ** (db / 20), 5);
    }
  });
  it("uses the film clock for reverb, boom rests and ducking across chapters", async () => {
    await temporary(async (dir) => {
      const fixture: ScorePlan = {
        seed: 29,
        segments: [
          { ...chapter, hits: [] },
          { ...chapter, style: "neural_ambient", hits: [{ atMs: 80, cue: "boom" }] },
        ],
      };
      const engine = new ScoreEngine();
      async function decode(name: string, words: { startMs: number; endMs: number }[]) {
        const wav = join(dir, name + ".wav");
        const raw = join(dir, name + ".f32");
        await engine.generate(fixture, wav, words);
        await ffmpeg(["-i", wav, "-f", "f32le", raw]);
        const bytes = await readFile(raw);
        return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
      }
      const bed = await decode("bed", []);
      const ducked = await decode("ducked", [{ startMs: 3700, endMs: 4300 }]);
      expect(bed.length).toBe(8000 * 96);
      expect(bed.subarray(3880 * 96, 4080 * 96).every((x) => x === 0)).toBe(true);
      for (const ms of [3750, 4140, 4900]) {
        const start = ms * 96;
        const window = bed.subarray(start, start + 960);
        const peak = Math.max(...window.map(Math.abs));
        const duckedPeak = Math.max(...ducked.subarray(start, start + 960).map(Math.abs));
        expect(peak).toBeGreaterThan(0.01);
        expect(duckedPeak / peak).toBeCloseTo(ms < 4300 ? 10 ** (-12 / 20) : 1, 5);
      }
    });
  });
  it("masters and independently meters a multi-style demo", async () => {
    await temporary(async (dir) => {
      const bus = join(dir, "bus.wav"),
        output = join(dir, "master.wav");
      await new ScoreEngine().generate(
        { ...plan, segments: [chapter, { ...chapter, style: "neural_ambient", hits: [] }] },
        bus,
      );
      await masterScore(bus, output);
      const { stderr } = await ffmpeg([
        "-i",
        output,
        "-af",
        "loudnorm=print_format=json",
        "-f",
        "null",
        "-",
      ]);
      const levels = JSON.parse(stderr.match(/\{\s*"input_i"[^}]*\}/)![0]) as Record<
        string,
        string
      >;
      expect(Math.abs(Number(levels.input_i) - mixLimits.targetLufs)).toBeLessThanOrEqual(
        mixLimits.toleranceLu,
      );
      expect(Number(levels.input_tp)).toBeLessThanOrEqual(mixLimits.truePeakDbtp);
    });
  });
});
