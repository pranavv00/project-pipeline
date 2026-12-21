import { describe, expect, it } from "vitest";
import { chooseWindow, CutList, CutMs, SourceMs, Transcript, TranscriptWord } from "@studio/core";
import { videoFilter } from "../src/footage/render";

const makeWord = (
  roman: string,
  sourceStartMs: number,
  sourceEndMs: number,
  cutStartMs: number,
  cutEndMs: number,
) =>
  TranscriptWord.parse({
    roman,
    heard: roman,
    language: "en",
    sourceStartMs: SourceMs.parse(sourceStartMs),
    sourceEndMs: SourceMs.parse(sourceEndMs),
    cutStartMs: CutMs.parse(cutStartMs),
    cutEndMs: CutMs.parse(cutEndMs),
    confidence: 0.95,
  });

describe("verify4 media: cut window and timeline agreement", () => {
  // BUG: narrow() in packages/core/src/meaning/window.ts:70-74 can start a kept range 10 ms
  // before the previous kept range ends (begin = start - 80 = 990 < 1000), producing a sub-frame
  // KeptRange that crashes videoFilter() in packages/media/src/footage/render.ts:14-15.
  it.fails("never lets chooseWindow emit a sub-frame kept range that crashes videoFilter", () => {
    const cut = CutList.parse({
      schemaVersion: 1,
      sourceSha256: "a".repeat(64),
      sourceDurationMs: 12000,
      cutDurationMs: 11000,
      settings: {
        silenceThresholdDb: -35,
        minSilenceMs: 400,
        padMs: 60,
        minKeepMs: 100,
        joinFadeMs: 12,
      },
      kept: [
        { sourceStartMs: 0, sourceEndMs: 1000, cutStartMs: 0 },
        { sourceStartMs: 2000, sourceEndMs: 12000, cutStartMs: 1000 },
      ],
      removed: [{ sourceStartMs: 1000, sourceEndMs: 2000, why: "silence" }],
      verified: null,
    });
    const transcript = Transcript.parse({
      schemaVersion: 1,
      engine: { name: "fake", model: "test", modelSha256: null },
      language: "en",
      cutDurationMs: 11000,
      words: [
        makeWord("intro.", 100, 950, 100, 950),
        makeWord("Why", 2070, 2400, 1070, 1400),
        makeWord("does", 2420, 2700, 1420, 1700),
        makeWord("it", 2720, 2900, 1720, 1900),
        makeWord("cost", 2920, 3200, 1920, 2200),
        makeWord("less?", 3220, 3600, 2220, 2600),
        makeWord("Because", 4400, 4800, 3400, 3800),
        makeWord("caching", 4820, 5200, 3820, 4200),
        makeWord("saves", 5220, 5500, 4220, 4500),
        makeWord("work.", 5520, 5900, 4520, 4900),
        makeWord("Extra", 8000, 8500, 7000, 7500),
        makeWord("tail.", 8520, 9000, 7520, 8000),
      ],
      gaps: [],
    });
    const chosen = chooseWindow(cut, transcript, 5000);
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) return;
    expect(() => videoFilter(chosen.cut)).not.toThrow();
  });

  // BUG: chooseWindow() (packages/core/src/meaning/window.ts:94) returns the un-windowed
  // `hookCandidates`, keeping `firstWords` from segments that were cut out of the edit.
  it.fails("drops cut-out segments from chooseWindow hookCandidates", () => {
    const cut = CutList.parse({
      schemaVersion: 1,
      sourceSha256: "a".repeat(64),
      sourceDurationMs: 12000,
      cutDurationMs: 12000,
      settings: {
        silenceThresholdDb: -35,
        minSilenceMs: 400,
        padMs: 60,
        minKeepMs: 100,
        joinFadeMs: 12,
      },
      kept: [{ sourceStartMs: 0, sourceEndMs: 12000, cutStartMs: 0 }],
      removed: [],
      verified: null,
    });
    const transcript = Transcript.parse({
      schemaVersion: 1,
      engine: { name: "fake", model: "test", modelSha256: null },
      language: "en",
      cutDurationMs: 12000,
      words: [
        makeWord("discarded", 100, 500, 100, 500),
        makeWord("opening.", 520, 900, 520, 900),
        makeWord("Why", 2000, 2400, 2000, 2400),
        makeWord("does", 2420, 2700, 2420, 2700),
        makeWord("it", 2720, 2900, 2720, 2900),
        makeWord("matter?", 2920, 3400, 2920, 3400),
        makeWord("Because", 4200, 4600, 4200, 4600),
        makeWord("speed", 4620, 5000, 4620, 5000),
        makeWord("wins.", 5020, 5500, 5020, 5500),
        makeWord("Later", 9000, 9400, 9000, 9400),
        makeWord("filler.", 9420, 9900, 9420, 9900),
      ],
      gaps: [],
    });
    const chosen = chooseWindow(cut, transcript, 5000);
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) return;
    const leaked = chosen.analysis.hookCandidates.some((c) =>
      c.firstWords.toLowerCase().includes("discarded"),
    );
    expect(leaked).toBe(false);
  });
});
