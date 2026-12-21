import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SOUND_EFFECTS, SoundCue } from "@studio/core";
import { effectWav, mixReelAudio } from "@studio/media";
import { ffmpeg, temporary } from "@studio/media/ffmpeg";
import { FOOTAGE_SOUNDS, MIXER_EFFECTS, toMixerCues } from "./sound";

describe("footage sound table and mixer adapter", () => {
  it("every gain in the table is either quiet or loud for both the plan builder and the plan check", () => {
    for (const [change, entry] of Object.entries(FOOTAGE_SOUNDS)) {
      expect(entry.gainDb <= -18 || entry.gainDb >= -12, `${change}: ${entry.gainDb}`).toBe(true);
    }
  });

  it("maps each contract effect to a mixer sound", () => {
    expect(Object.keys(MIXER_EFFECTS)).toEqual([...SOUND_EFFECTS]);
    for (const sound of Object.values(MIXER_EFFECTS)) {
      expect(() => effectWav(sound)).not.toThrow();
    }
  });

  it("converts decibels to the mixer's linear gain and keeps the change time", () => {
    const cue = SoundCue.parse({
      id: "S1",
      effect: "click_soft",
      hitMs: 2033,
      gainDb: -6,
      cause: { change: "cutaway_in", ref: "C1" },
    });
    const mapped = toMixerCues([cue]);
    expect(mapped).toHaveLength(1);
    expect(mapped[0]?.sound).toBe("click-soft");
    expect(mapped[0]?.atMs).toBe(2000);
    expect(mapped[0]?.gain).toBeCloseTo(0.501, 3);
  });

  it("an effect for a picture change at 2,000 ms peaks between 2,020 and 2,060 ms in the mixed file", async () => {
    await temporary(async (dir) => {
      const voice = join(dir, "voice.wav");
      const output = join(dir, "mix.wav");
      await ffmpeg([
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=100:sample_rate=48000:duration=4",
        "-af",
        "volume=-20dB",
        "-ac",
        "2",
        voice,
      ]);
      const cue = SoundCue.parse({
        id: "S1",
        effect: "click",
        hitMs: 2033,
        gainDb: -12,
        cause: { change: "cutaway_in", ref: "C1" },
      });
      const result = await mixReelAudio({
        voice,
        words: [],
        cues: toMixerCues([cue]),
        output,
      });
      expect(result.placed[0]?.hitMs).toBe(2033);
      const wav = await readFile(output);
      const frames = (wav.length - 44) / 4;
      let maxDiff = -1;
      let peakFrame = 0;
      let prev = wav.readInt16LE(44);
      for (let n = 1; n < frames; n++) {
        const sample = wav.readInt16LE(44 + n * 4);
        const diff = Math.abs(sample - prev);
        if (diff > maxDiff) {
          maxDiff = diff;
          peakFrame = n;
        }
        prev = sample;
      }
      const peakMs = peakFrame / 48;
      expect(peakMs).toBeGreaterThanOrEqual(2020);
      expect(peakMs).toBeLessThanOrEqual(2060);
    });
  }, 60_000);
});
