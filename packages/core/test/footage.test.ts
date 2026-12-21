import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  Box,
  CraftReport,
  CutList,
  EditPlan,
  FramingTrack,
  OwnershipDeclaration,
  SourceClip,
  Transcript,
  cutToSource,
  sourceToCut,
} from "../src/footage";

/** Plain JSON, so a case can break a plan in ways the types would not allow. */
type Json = Record<string, unknown>;

/** Reads a dotted path such as `cut.kept.0` out of plain JSON. */
function get(root: unknown, path: string): unknown {
  return path.split(".").reduce((node, key) => (node as Json)[key], root);
}

/** Sets each dotted path in a copy of the JSON and returns the copy. */
function edit(root: Json, changes: Record<string, unknown>): Json {
  const copy = structuredClone(root);
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.split(".");
    const parent = keys.length === 1 ? copy : get(copy, keys.slice(0, -1).join("."));
    (parent as Json)[keys.at(-1)!] = value;
  }
  return copy;
}

/** Every issue message from parsing a value, joined, or "" when it parses. */
function issues(schema: z.ZodType, value: unknown): string {
  const result = schema.safeParse(value);
  return result.success ? "" : result.error.issues.map((i) => i.message).join(" | ");
}

const times = (a: number, b: number, c: number, d: number) => ({
  sourceStartMs: a,
  sourceEndMs: b,
  cutStartMs: c,
  cutEndMs: d,
});
const word = (heard: string, roman: string, t: Json, language = "hi") => ({
  heard,
  roman,
  language,
  ...t,
  confidence: 0.9,
});

/**
 * A ten-second clip with two stretches of speech: a question, then a number.
 * Kept 500-4000 and 5000-9000 ms of the clip, so the edit is 7500 ms.
 */
const CUT: Json = {
  schemaVersion: 1,
  sourceSha256: "b".repeat(64),
  sourceDurationMs: 10000,
  cutDurationMs: 7500,
  settings: {
    silenceThresholdDb: -32,
    minSilenceMs: 450,
    padMs: 120,
    minKeepMs: 250,
    joinFadeMs: 10,
  },
  kept: [
    { sourceStartMs: 500, sourceEndMs: 4000, cutStartMs: 0 },
    { sourceStartMs: 5000, sourceEndMs: 9000, cutStartMs: 3500 },
  ],
  removed: [
    { sourceStartMs: 0, sourceEndMs: 500, why: "silence" },
    { sourceStartMs: 4000, sourceEndMs: 5000, why: "silence" },
    { sourceStartMs: 9000, sourceEndMs: 10000, why: "silence" },
  ],
  verified: null,
};

const TRANSCRIPT: Json = {
  schemaVersion: 1,
  engine: { name: "fake", model: "fixture", modelSha256: null },
  language: "hinglish",
  cutDurationMs: 7500,
  words: [
    word("क्या", "kya", times(500, 800, 0, 300)),
    word("आप", "aap", times(820, 1100, 320, 600)),
    word("जानते", "jaante", times(1120, 1500, 620, 1000)),
    word("हैं", "hain", times(1520, 1800, 1020, 1300)),
    word("AI", "AI", times(5000, 5300, 3500, 3800), "en"),
    word("ने", "ne", times(5320, 5500, 3820, 4000)),
    word("40", "40", times(5520, 5900, 4020, 4400)),
    word("लाख", "lakh", times(5920, 6300, 4420, 4800)),
    word("jobs", "jobs", times(6320, 6800, 4820, 5300), "en"),
    word("बदलीं", "badli", times(6820, 7300, 5320, 5800)),
  ],
  gaps: [],
};

const CUTAWAY = { id: "C1", beat: "B2", graphic: "stat", startMs: 4020, endMs: 5800, variant: 0 };

const PLAN: Json = {
  schemaVersion: 1,
  clipSha256: "a".repeat(64),
  cut: CUT,
  transcript: TRANSCRIPT,
  aspects: ["9:16"],
  framing: [
    {
      schemaVersion: 1,
      aspect: "9:16",
      detector: "face",
      confidence: 0.8,
      sourceWidth: 1080,
      sourceHeight: 1920,
      keys: [
        {
          sourceMs: 0,
          crop: { left: 0, top: 0, right: 1, bottom: 1 },
          face: { left: 0.3, top: 0.2, right: 0.7, bottom: 0.5 },
        },
      ],
    },
  ],
  beats: [
    { id: "B1", words: { first: 0, last: 3 }, kinds: ["question"], emphasis: 2 },
    {
      id: "B2",
      words: { first: 4, last: 9 },
      kinds: ["number", "statement"],
      emphasis: 6,
      numbers: [{ words: { first: 6, last: 7 }, value: 4000000, unit: "lakh", display: "40 lakh" }],
      concepts: [{ name: "ai", icon: "chip", word: 4 }],
    },
  ],
  hook: {
    candidates: [
      {
        sourceStartMs: 500,
        sourceEndMs: 1800,
        firstWords: "kya aap jaante hain",
        scores: { strength: 0.8, standalone: 0.9, payoff: 0.7, delivery: 0.6 },
        total: 0.75,
        reasons: ["opens on a direct question"],
      },
    ],
    chosen: 0,
    title: { first: 0, last: 3 },
    firstCutMs: 1000,
  },
  look: { id: "data", how: "rule", rule: "number_beats", reason: "the clip turns on a number" },
  captions: {
    mode: "word_by_word",
    groups: [
      { words: { first: 0, last: 1 }, startMs: 0, endMs: 600 },
      { words: { first: 2, last: 3 }, startMs: 600, endMs: 1300 },
      { words: { first: 4, last: 6 }, startMs: 3480, endMs: 4400, keyWords: [6] },
      { words: { first: 7, last: 9 }, startMs: 4400, endMs: 5800 },
    ],
  },
  cutaways: [CUTAWAY],
  camera: [{ id: "M1", atMs: 4020, kind: "punch", scale: 1.08, durationMs: 500 }],
  sounds: [
    {
      id: "S1",
      effect: "pop",
      hitMs: 4053,
      gainDb: -6,
      cause: { change: "cutaway_in", ref: "C1" },
    },
  ],
  decisions: [
    {
      stage: "look",
      subject: "look",
      choice: "data",
      reason: "one beat carries a spoken number",
      rejected: ["editorial: fewer than two questions"],
    },
  ],
};

type Case = [what: string, changes: Record<string, unknown>, message: string];

describe("the edit plan", () => {
  it("accepts a small valid plan", () => {
    expect(issues(EditPlan, PLAN)).toBe("");
  });

  describe("cut list", () => {
    it.each<Case>([
      [
        "a kept range that ends before it starts",
        { "kept.0.sourceEndMs": 400 },
        "end after it starts",
      ],
      [
        "a kept range that does not follow the one before",
        { "kept.1.cutStartMs": 3400 },
        "must be 3500",
      ],
      ["a length that is not the kept ranges end to end", { cutDurationMs: 7600 }, "must be 7500"],
      [
        "a stretch of the clip nothing accounts for",
        { removed: [get(CUT, "removed.0"), get(CUT, "removed.2")] },
        "nothing says what happens",
      ],
      ["a removal that overlaps a kept range", { "removed.0.sourceEndMs": 700 }, "overlap"],
      ["ranges that stop before the clip ends", { sourceDurationMs: 11000 }, "not the clip's end"],
      [
        "a cut file whose length does not match",
        { verified: { outputSha256: "c".repeat(64), outputDurationMs: 7600, maxJoinErrorMs: 0 } },
        "does not match the list",
      ],
    ])("refuses %s", (_, changes, message) => {
      expect(issues(CutList, edit(CUT, changes))).toContain(message);
    });

    it("maps both ways between clip time and edit time", () => {
      const cut = CutList.parse(CUT);
      expect(cutToSource(cut, 0)).toBe(500);
      expect(cutToSource(cut, 3500)).toBe(5000);
      expect(cutToSource(cut, 7500)).toBe(9000);
      expect(sourceToCut(cut, 5520)).toBe(4020);
      expect(sourceToCut(cut, 4500)).toBeNull();
      expect(() => cutToSource(cut, 7501)).toThrow(RangeError);
    });
  });

  describe("transcript", () => {
    it.each<Case>([
      ["Devanagari in the shown text", { "words.0.roman": "क्या" }, "Roman letters only"],
      [
        "a word that lasts longer in the edit than in the clip",
        { "words.0.cutEndMs": 310 },
        "as long in the clip",
      ],
      [
        "words that overlap",
        { "words.1": word("आप", "aap", times(700, 1100, 200, 600)) },
        "must not overlap",
      ],
      ["a word past the edit's end", { cutDurationMs: 5000 }, "past the edit's end"],
      [
        "a word inside a stretch with no word times",
        { gaps: [{ cutStartMs: 100, cutEndMs: 400, why: "repetition" }] },
        "no word may fall inside it",
      ],
    ])("refuses %s", (_, changes, message) => {
      expect(issues(Transcript, edit(TRANSCRIPT, changes))).toContain(message);
    });
  });

  it.each<Case>([
    ["a transcript made from another cut", { "transcript.cutDurationMs": 7400 }, "different cut"],
    [
      "a word whose two times disagree with the cut",
      { "transcript.words.4": word("AI", "AI", times(5010, 5310, 3500, 3800), "en") },
      "disagree with the cut",
    ],
    ["beats that leave words out", { "beats.1.words.last": 8 }, "must cover all 10 words"],
    ["beats out of order", { "beats.1.words.first": 5 }, "must start at word 4"],
    ["an emphasis outside its beat", { "beats.0.emphasis": 6 }, "one of the beat's words"],
    [
      "a number shown with words that were not spoken",
      { "beats.1.numbers.0.display": "40 crore" },
      "not spoken",
    ],
    ["a number beat with no number", { "beats.1.numbers": [] }, "names its number"],
    ["a beat past the transcript", { "beats.1.words.last": 12 }, "past the transcript"],
    ["a hook choice that is not a candidate", { "hook.chosen": 1 }, "one of the candidates"],
    [
      "an edit that does not open on its hook",
      { "hook.candidates.0.sourceStartMs": 5000 },
      "open on the chosen hook",
    ],
    ["a title strip of two words", { "hook.title": { first: 0, last: 1 } }, "3 to 6 spoken words"],
    [
      "a title strip from a later sentence",
      { "hook.title": { first: 4, last: 6 } },
      "opening sentence",
    ],
    ["a look that needs a cutout", { "look.id": "cinematic" }, "Invalid option"],
    ["an aspect with no framing", { aspects: ["9:16", "16:9"] }, "no framing for 16:9"],
    [
      "a crop that is not the aspect",
      { "framing.0.keys.0.crop.right": 0.8 },
      "the crop must be 9:16",
    ],
    [
      "framing that does not start at the first frame",
      { "framing.0.keys.0.sourceMs": 40 },
      "the first key is at 0",
    ],
    [
      "captions in another mode than the look's",
      { "captions.mode": "phrase" },
      "shows words as word_by_word",
    ],
    [
      "caption groups that share words",
      { "captions.groups.1.words.first": 1 },
      "must not share or reorder",
    ],
    [
      "caption groups that overlap in time",
      { "captions.groups.1.startMs": 500 },
      "must not overlap in time",
    ],
    [
      "a caption that shows after its first word",
      { "captions.groups.2.startMs": 3600 },
      "never after",
    ],
    [
      "a caption that leaves before its last word ends",
      { "captions.groups.3.endMs": 5700 },
      "until its last word ends",
    ],
    [
      "a key word outside its caption",
      { "captions.groups.2.keyWords": [8] },
      "one of the group's words",
    ],
    [
      "a caption past the transcript",
      { "captions.groups.3.words.last": 10 },
      "past the transcript",
    ],
    [
      "a graphic its beat has nothing for",
      { "cutaways.0.graphic": "compare" },
      "nothing for a compare",
    ],
    ["a cutaway for a beat that does not exist", { "cutaways.0.beat": "B9" }, "no beat B9"],
    [
      "cutaways that overlap",
      {
        cutaways: [
          CUTAWAY,
          { ...CUTAWAY, id: "C2", graphic: "accent", startMs: 5000, endMs: 6000 },
        ],
      },
      "must not overlap",
    ],
    ["a camera move past the end", { "camera.0.atMs": 7400 }, "past the edit's end"],
    [
      "a sound with nothing on screen to cause it",
      { "sounds.0.cause.ref": "C7" },
      "nothing on screen is C7",
    ],
    ["a sound past the end", { "sounds.0.hitMs": 7600 }, "past the edit's end"],
    ["a sound louder than its own level", { "sounds.0.gainDb": 3 }, "<=0"],
    ["a plan with no record of its decisions", { decisions: [] }, ">=1"],
    ["another schema version", { schemaVersion: 2 }, "Invalid input"],
  ])("refuses %s", (_, changes, message) => {
    expect(issues(EditPlan, edit(PLAN, changes))).toContain(message);
  });

  it("refuses a box with no size", () => {
    expect(issues(Box, { left: 0.5, top: 0, right: 0.5, bottom: 1 })).toContain(
      "a box must have size",
    );
  });
});

describe("the source clip", () => {
  const declaration: Json = {
    ownFootage: true,
    declaredBy: "operator",
    declaredAt: "2026-12-21T18:00:00+05:30",
    fileName: "IMG_0412.MOV",
  };
  const clip: Json = {
    schemaVersion: 1,
    declaration,
    original: {
      storageKey: "v/source/original.mov",
      sha256: "a".repeat(64),
      probe: {
        container: "mov",
        videoCodec: "hevc",
        audioCodec: "aac",
        codedWidth: 1920,
        codedHeight: 1080,
        rotation: 90,
        width: 1080,
        height: 1920,
        durationMs: 98133,
        frameRate: { average: 29.97, variable: true },
        pixelFormat: "yuv420p10le",
        transfer: "hlg",
        bitDepth: 10,
        audio: { sampleRate: 44100, channels: 1 },
        sizeBytes: 156000000,
      },
    },
    normalised: {
      storageKey: "v/source/normalised.mp4",
      sha256: "b".repeat(64),
      width: 1080,
      height: 1920,
      fps: 30,
      durationMs: 98100,
    },
  };

  it("accepts a phone clip declared as the operator's own", () => {
    expect(issues(SourceClip, clip)).toBe("");
  });
  it.each(["https://example.com/clip.mp4", "file:clip.mp4", "../raw/clip.mp4", "C:\\clip.mp4"])(
    "refuses %s as the declared file",
    (fileName) => {
      expect(issues(OwnershipDeclaration, { ...declaration, fileName })).toContain(
        "a bare file name, not a path or a URL",
      );
    },
  );
  it("refuses a clip nobody declared as their own", () => {
    expect(issues(OwnershipDeclaration, { ...declaration, ownFootage: false })).not.toBe("");
  });
  it("refuses a normalised copy that changed the clip's length", () => {
    expect(issues(SourceClip, edit(clip, { "normalised.durationMs": 97000 }))).toContain(
      "normalising must keep the clip's length",
    );
  });
  it("refuses sound with no codec", () => {
    expect(issues(SourceClip, edit(clip, { "original.probe.audioCodec": null }))).toContain(
      "audioCodec and audio must both be present or both be null",
    );
  });
});

describe("framing", () => {
  it("accepts a 16:9 crop from a landscape clip", () => {
    const track = {
      schemaVersion: 1,
      aspect: "16:9",
      detector: "motion",
      confidence: 0.4,
      sourceWidth: 1920,
      sourceHeight: 1080,
      keys: [{ sourceMs: 0, crop: { left: 0, top: 0, right: 1, bottom: 1 }, face: null }],
    };
    expect(issues(FramingTrack, track)).toBe("");
  });
});

describe("craft reports", () => {
  it("refuses a report that passes with a failing finding", () => {
    const report = {
      schemaVersion: 1,
      subject: "plan",
      passed: true,
      findings: [{ rule: "caption_group_size", severity: "fail", reason: "six words", atMs: 600 }],
    };
    expect(issues(CraftReport, report)).toContain("a report passes exactly when no finding fails");
    expect(issues(CraftReport, { ...report, passed: false })).toBe("");
  });
});
