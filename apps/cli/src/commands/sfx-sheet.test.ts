import { join } from "node:path";
import { expect, it } from "vitest";
import { mixLimits, probe } from "@studio/media";
import { temporary } from "@studio/media/ffmpeg";
import { mixKitDemo } from "./sfx-sheet";

it("delivers a measured 20-second stereo demo with the full action sequence", () =>
  temporary(async (dir) => {
    const result = await mixKitDemo("engraving", join(dir, "proof.wav"));
    expect(await probe(result.output)).toMatchObject({
      durationMs: 20000,
      channels: 2,
      sampleRate: 48000,
    });
    expect(result.placed).toHaveLength(27);
    expect(result.clippedSamples).toBe(0);
    expect(Math.abs(result.lufs - mixLimits.targetLufs)).toBeLessThanOrEqual(mixLimits.toleranceLu);
    expect(result.truePeakDbtp).toBeLessThanOrEqual(mixLimits.truePeakDbtp);
    expect(result.effectDbfs).toBeGreaterThanOrEqual(mixLimits.minEffectDbfs);
    expect(result.effectPeak).toBeLessThanOrEqual(mixLimits.maxEffectPeak);
  }));
