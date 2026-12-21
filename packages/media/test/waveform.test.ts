import { expect, it } from "vitest";
import { COMPONENT_PROPS } from "@studio/core";
import { pcmWave } from "../src/sfx/sounds";
import { wav } from "../src/voice/audio";
import { waveform } from "../src/waveform";

/** A second each of silence, a quiet tone and a tone twice as loud, at 24 kHz. */
const tone = Buffer.alloc(24000 * 3 * 2);
for (let i = 24000; i < 72000; i++)
  tone.writeInt16LE(Math.round((i < 48000 ? 8000 : 16000) * Math.sin(i * 0.3)), i * 2);

it("gives one amplitude per frame, with the loudest at 1", () => {
  const levels = waveform(wav(tone));
  expect(levels).toHaveLength(90);
  expect(Math.max(...levels)).toBe(1);
  expect(levels.slice(0, 30).every((v) => v === 0)).toBe(true);
  for (const v of levels.slice(31, 59)) expect(v).toBeCloseTo(0.5, 1);
  for (const v of levels.slice(61)) expect(v).toBeGreaterThan(0.95);
  expect(COMPONENT_PROPS.waveform_reveal.parse({ levels, word: "Not human" }).levels).toEqual(
    levels,
  );
});

it("reads one line out of a narration, and silence past the end", () => {
  expect(waveform(wav(tone), { startMs: 1000, endMs: 2000 })).toHaveLength(30);
  expect(waveform(wav(tone), { startMs: 2500, endMs: 3500 }).slice(15)).toEqual(Array(15).fill(0));
  expect(waveform(wav(tone), { fps: 60 })).toHaveLength(180);
});

it("mixes the channels of a stereo file down to one", () => {
  const stereo = new Float32Array(48000 * 2);
  // Opposite in the first half, so they cancel, and alike in the second.
  for (let i = 0; i < 48000; i++) {
    const v = 0.5 * Math.sin(i * 0.2);
    stereo[i * 2] = v;
    stereo[i * 2 + 1] = i < 24000 ? -v : v;
  }
  const levels = waveform(pcmWave(stereo, 2));
  expect(levels).toHaveLength(30);
  expect(Math.max(...levels.slice(0, 15))).toBeLessThan(0.01);
  expect(Math.min(...levels.slice(15))).toBeGreaterThan(0.95);
});

it("refuses what it cannot read", () => {
  expect(() => waveform(Buffer.from("not a sound at all"))).toThrow("not a WAV file");
  const eight = Buffer.from(wav(tone));
  eight.writeUInt16LE(8, 34);
  expect(() => waveform(eight)).toThrow("8 bits");
  expect(() => waveform(wav(tone), { startMs: 5, endMs: 1 })).toThrow("no such span");
});
