import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  FakeVoice,
  effectWav,
  measureLoudness,
  mixReelAudio,
  pictureSounds,
  probe,
  type SfxName,
} from "../index";
import { ffmpeg, temporary } from "../ffmpeg/run";
import { scheduleEffects } from "./cues";

const ranges: Record<SfxName, [number, number]> = {
  pop: [650, 800],
  click: [300, 400],
  "click-soft": [300, 400],
  whoosh: [700, 1100],
  "whoosh-short": [500, 650],
  "whoosh-cinematic": [3000, 4000],
  "impact-bass-1": [500, 1000],
  "impact-bass-2": [2300, 3000],
  riser: [3500, 4300],
  sparkle: [1600, 2000],
  typing: [800, 1500],
  "key-press": [80, 240],
  chime: [800, 1500],
  ping: [400, 800],
  notification: [700, 1300],
  error: [300, 600],
  "glitch-1": [150, 400],
  "glitch-2": [150, 400],
  "glitch-3": [150, 400],
  "typewriter-key": [100, 200],
  "carriage-return": [650, 1000],
  "terminal-key": [75, 150],
  "projector-start": [850, 1200],
  "projector-loop": [1000, 1000],
  "relay-click": [80, 150],
  "gear-turn": [350, 650],
  "tape-step": [120, 250],
  "go-stone": [150, 350],
  "chess-piece": [200, 400],
  checker: [100, 200],
  "static-burst": [200, 450],
  heartbeat: [420, 700],
  "deep-boom": [1800, 2600],
  rewind: [700, 1200],
  "ruler-slide": [350, 650],
  bell: [1500, 2200],
  "card-in": [200, 350],
  "card-out": [250, 450],
  "glitch-skip": [200, 400],
  "glitch-tear": [150, 350],
  stamp: [180, 350],
  "page-turn": [400, 750],
  "counter-roll": [300, 600],
};

it("synthesizes distinct repeatable non-silent 48 kHz WAVs in the intended duration ranges", () => {
  const names = Object.keys(ranges) as SfxName[];
  const waves: Buffer[] = [];
  for (const name of names) {
    const bytes = effectWav(name);
    expect(bytes.equals(effectWav(name))).toBe(true);
    expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
    expect(bytes.readUInt32LE(24)).toBe(48000);
    const ms = (bytes.length - 44) / 96;
    expect(ms).toBeGreaterThanOrEqual(ranges[name][0]);
    expect(ms).toBeLessThanOrEqual(ranges[name][1]);
    expect(bytes.subarray(44).some((x) => x !== 0)).toBe(true);
    expect(waves.some((other) => other.equals(bytes))).toBe(false);
    waves.push(bytes);
  }
  // Hash the delivered PCM and headers in catalog order. https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options
  expect(createHash("sha256").update(Buffer.concat(waves)).digest("hex")).toBe(
    "34c1b58130555be1a5edc88afa8cfe07dfbfa7dff4b5be680c0884c5abc5c9b9",
  );
});

it("resolves collisions by gain, spaces loud events and avoids triples", () => {
  const cues = [
    { ...pictureSounds.setup, atMs: 100 },
    { ...pictureSounds.punch, atMs: 300 },
    ...[900, 1200, 1500].map((atMs) => ({ ...pictureSounds.cut, atMs })),
  ];
  expect(scheduleEffects(cues, [], 2000).map((c) => c.sound)).toEqual([
    "impact-bass-1",
    "pop",
    "click",
    "pop",
  ]);
});

async function fixture(dir: string) {
  const clip = await new FakeVoice().synthesize(
    "One two three four five six seven eight nine ten one two three four five six seven eight nine ten",
    "tone",
    "en",
  );
  const voice = join(dir, "voice.wav");
  await writeFile(voice, clip.audio);
  return { voice, words: clip.words, output: join(dir, "mix.wav") };
}

it("moves consonant hits and delivers identical measured stereo for ten shuffled cues", () =>
  temporary(async (dir) => {
    const input = await fixture(dir);
    const cues = input.words
      .filter((_, i) => i % 2 === 0)
      .map(({ startMs }, i) => ({
        ...[pictureSounds.cut, pictureSounds.move, pictureSounds.counter][i % 3]!,
        atMs: startMs,
      }));
    const result = await mixReelAudio({ ...input, cues });
    expect(result.placed).toHaveLength(10);
    expect(result.placed[0]?.hitMs).toBe(90);
    expect(result.clippedSamples).toBe(0);
    expect(result.channelRms.every((x) => x > 0)).toBe(true);
    expect(result.effectDbfs).toBeGreaterThan(-48);
    expect(result.truePeakDbtp).toBeLessThanOrEqual(-1.5);
    expect(Math.abs(result.lufs + 14)).toBeLessThanOrEqual(1);
    expect(await measureLoudness(input.output)).toBe(result.lufs);
    expect(await probe(input.output)).toMatchObject({
      sampleRate: 48000,
      channels: 2,
      durationMs: input.words.at(-1)!.endMs,
    });
    const original = await readFile(input.output);
    const shuffled = [4, 1, 9, 0, 8, 2, 5, 7, 6, 3].map((i) => cues[i]!);
    await mixReelAudio({ ...input, cues: shuffled });
    expect(original.equals(await readFile(input.output))).toBe(true);
  }));

it("normalizes voice alone and rejects missing or overpowering effects", () =>
  temporary(async (dir) => {
    const input = await fixture(dir);
    const result = await mixReelAudio({ ...input, cues: [] });
    expect(Math.abs(result.lufs + 14)).toBeLessThanOrEqual(1);
    expect(result.effectDbfs).toBeNull();
    const mix = (gain: number) =>
      mixReelAudio({ ...input, cues: [{ sound: "pop", atMs: 400, gain }] });
    await expect(mix(0.000001)).rejects.toThrow(/No audible effects/);
    await expect(mix(2)).rejects.toThrow(/Effects too loud/);
  }));

it("ducks a constant music tone by 8 dB under speech and releases it in a gap", () =>
  temporary(async (dir) => {
    const voice = join(dir, "voice.wav"),
      music = join(dir, "music.wav"),
      output = join(dir, "out.wav");
    for (const [path, hz] of [
      [voice, 300],
      [music, 700],
    ] as const)
      await ffmpeg(["-f", "lavfi", "-i", `sine=f=${hz}:r=48000:d=3`, path]);
    await mixReelAudio({ voice, music, output, cues: [], words: [{ startMs: 1000, endMs: 2000 }] });
    const bytes = await readFile(output);
    function tone(start: number, hz: number) {
      let sum = 0;
      for (let i = 0; i < 4800; i++)
        sum +=
          bytes.readInt16LE(44 + 4 * (start * 48 + i)) * Math.sin((2 * Math.PI * i * hz) / 48000);
      return sum;
    }
    expect(20 * Math.log10(tone(1500, 700) / tone(500, 700))).toBeCloseTo(-8, 1);
    expect(tone(1500, 300) / tone(500, 300)).toBeCloseTo(1, 3);
  }));

it("rejects an empty channel, and keeps the voice when no effect fits between the words", () =>
  temporary(async (dir) => {
    const input = await fixture(dir);
    const voice = join(dir, "one-sided.wav");
    await ffmpeg(["-i", input.voice, "-af", "pan=stereo|c0=c0|c1=0*c0", voice]);
    await expect(mixReelAudio({ ...input, voice, cues: [] })).rejects.toThrow(/stereo channel/);
    const cues = [{ ...pictureSounds.cut, atMs: input.words.at(-1)!.endMs }];
    expect(await mixReelAudio({ ...input, cues })).toMatchObject({
      ...{ placed: [], dropped: 1, effectDbfs: null, effectPeak: 0 },
    });
  }));
