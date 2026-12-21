import { describe, expect, it } from "vitest";
import { CRAFT_RULES, CRAFT_RULE_LIST, checkPlan } from "../../src/craft";
import { CraftFinding, CraftReport, EditPlan } from "../../src/footage";

type Json = Record<string, unknown>;

function get(root: unknown, path: string): unknown {
  return path.split(".").reduce((node, key) => (node as Json)[key], root);
}

function edit(root: Json, changes: Record<string, unknown>): Json {
  const copy = structuredClone(root);
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.split(".");
    const parent = keys.length === 1 ? copy : get(copy, keys.slice(0, -1).join("."));
    (parent as Json)[keys.at(-1)!] = value;
  }
  return copy;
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
 * The exact schema-valid plan fixture from `packages/core/test/footage.test.ts`,
 * kept to verify that craft rules catch its toy-fixture gaps.
 */
const SCHEMA_FIXTURE_PLAN: Json = {
  schemaVersion: 1,
  clipSha256: "a".repeat(64),
  cut: {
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
  },
  transcript: {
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
  },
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
  cutaways: [{ id: "C1", beat: "B2", graphic: "stat", startMs: 4020, endMs: 5800, variant: 0 }],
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

/**
 * Derived from `SCHEMA_FIXTURE_PLAN` with realistic pacing, 3 key words,
 * first cut at 1800 ms on a spoken word, and final holds to 7500 ms so every
 * craft rule passes with zero findings.
 */
const BASE_PLAN: Json = edit(SCHEMA_FIXTURE_PLAN, {
  "transcript.words": [
    word("क्या", "kya", times(500, 1200, 0, 700)),
    word("आप", "aap", times(1300, 2000, 800, 1500)),
    word("जानते", "jaante", times(2100, 2900, 1600, 2400)),
    word("हैं", "hain", times(3000, 3900, 2500, 3400)),
    word("AI", "AI", times(5000, 5600, 3500, 4100), "en"),
    word("ne", "ne", times(5700, 6200, 4200, 4700)),
    word("40", "40", times(6300, 6900, 4800, 5400)),
    word("लाख", "lakh", times(7000, 7600, 5500, 6100)),
    word("jobs", "jobs", times(7700, 8300, 6200, 6800), "en"),
    word("बदलीं", "badli", times(8400, 8900, 6900, 7400)),
  ],
  "hook.candidates.0.sourceEndMs": 3900,
  "hook.firstCutMs": 1800,
  "captions.groups": [
    { words: { first: 0, last: 1 }, startMs: 0, endMs: 1500, keyWords: [0] },
    { words: { first: 2, last: 3 }, startMs: 1560, endMs: 3400, keyWords: [2] },
    { words: { first: 4, last: 6 }, startMs: 3480, endMs: 5400, keyWords: [6] },
    { words: { first: 7, last: 9 }, startMs: 5480, endMs: 7500 },
  ],
  cutaways: [{ id: "C1", beat: "B2", graphic: "stat", startMs: 5700, endMs: 7500, variant: 0 }],
  camera: [
    { id: "M1", atMs: 1800, kind: "punch", scale: 1.08, durationMs: 500 },
    { id: "M2", atMs: 3800, kind: "crop_cut", scale: 1.1, durationMs: 500 },
  ],
  sounds: [
    {
      id: "S1",
      effect: "pop",
      hitMs: 1833,
      gainDb: -6,
      cause: { change: "hook_cut", ref: "M1" },
    },
    {
      id: "S2",
      effect: "click",
      hitMs: 5733,
      gainDb: -6,
      cause: { change: "cutaway_in", ref: "C1" },
    },
  ],
});

function runRules(json: Json) {
  const plan = EditPlan.parse(json);
  const report = checkPlan(plan);
  expect(CraftReport.safeParse(report).success).toBe(true);
  expect(report.subject).toBe("plan");
  expect(report.passed).toBe(!report.findings.some((f) => f.severity === "fail"));
  return report;
}

describe("craft rule registry", () => {
  it("gives every rule a unique id matching its key", () => {
    const ids = CRAFT_RULE_LIST.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [key, spec] of Object.entries(CRAFT_RULES)) {
      expect(spec.id).toBe(key);
      expect(spec.source.length).toBeGreaterThan(0);
    }
  });

  it("every rule id is a valid CraftFinding rule slug", () => {
    for (const spec of CRAFT_RULE_LIST) {
      expect(
        CraftFinding.safeParse({
          rule: spec.id,
          severity: spec.severity,
          reason: "x",
          atMs: null,
        }).success,
      ).toBe(true);
    }
  });
});

describe("checkPlan", () => {
  it("passes the craft-clean baseline plan with zero findings", () => {
    const report = runRules(BASE_PLAN);
    expect(report.passed).toBe(true);
    expect(report.findings).toEqual([]);
  });

  it("flags the raw k0 schema fixture where its toy timings break craft rules", () => {
    const report = runRules(SCHEMA_FIXTURE_PLAN);
    expect(report.passed).toBe(false);
    expect([...new Set(report.findings.map((f) => f.rule))].sort()).toEqual([
      "dead_stretch",
      "final_card_hold",
      "first_picture_change",
      "key_word_count",
      "picture_change_interval",
    ]);
  });

  it("accepts a typography look (editorial) with no separate caption track", () => {
    const editorial = edit(BASE_PLAN, {
      "look.id": "editorial",
      "captions.mode": "typography",
      "captions.groups": [],
      cutaways: [],
      sounds: [
        {
          id: "S1",
          effect: "pop",
          hitMs: 1833,
          gainDb: -6,
          cause: { change: "hook_cut", ref: "M1" },
        },
      ],
    });
    const report = runRules(editorial);
    expect(report.passed).toBe(true);
    expect(report.findings).toEqual([]);
  });

  it.each<[label: string, rule: string, mutate: (plan: Json) => Json]>([
    [
      "first_frame_designed (bare opening frame)",
      "first_frame_designed",
      (p) =>
        edit(p, {
          "hook.title": null,
          "hook.candidates.0.sourceStartMs": 600,
          "transcript.words.0": word("क्या", "kya", times(600, 1200, 100, 700)),
          "captions.groups.0.startMs": 100,
        }),
    ],
    [
      "first_picture_change (too early at 1000 ms)",
      "first_picture_change",
      (p) => edit(p, { "hook.firstCutMs": 1000 }),
    ],
    [
      "first_picture_change (between spoken words)",
      "first_picture_change",
      (p) => edit(p, { "hook.firstCutMs": 1550 }),
    ],
    [
      "no_early_card_over_face (cutaway at 2000 ms over detected face)",
      "no_early_card_over_face",
      (p) =>
        edit(p, {
          cutaways: [
            { id: "C0", beat: "B1", graphic: "accent", startMs: 2000, endMs: 2600, variant: 0 },
            get(p, "cutaways.0"),
          ],
        }),
    ],
    [
      "picture_change_interval (2200 ms gap between camera moves)",
      "picture_change_interval",
      (p) => edit(p, { "camera.1.atMs": 4500 }),
    ],
    [
      "cutaway_spacing (700 ms gap on data look requiring 1500 ms)",
      "cutaway_spacing",
      (p) =>
        edit(p, {
          cutaways: [
            { id: "C0", beat: "B2", graphic: "accent", startMs: 4400, endMs: 5000, variant: 0 },
            get(p, "cutaways.0"),
          ],
        }),
    ],
    [
      "cutaway_share (42.7% on data look allowing 40%)",
      "cutaway_share",
      (p) =>
        edit(p, {
          "cutaways.0.startMs": 4300,
          camera: [
            get(p, "camera.0"),
            get(p, "camera.1"),
            { id: "M3", atMs: 5900, kind: "punch", scale: 1.06, durationMs: 500 },
          ],
        }),
    ],
    [
      "key_word_count (only 1 key word)",
      "key_word_count",
      (p) =>
        edit(p, {
          "captions.groups.0.keyWords": [],
          "captions.groups.1.keyWords": [],
        }),
    ],
    [
      "key_word_count (5 key words)",
      "key_word_count",
      (p) =>
        edit(p, {
          "captions.groups.0.keyWords": [0, 1],
          "captions.groups.3.keyWords": [7],
        }),
    ],
    [
      "caption_group_size (1-word group on data look requiring 2-4)",
      "caption_group_size",
      (p) =>
        edit(p, {
          "captions.groups.0": {
            words: { first: 0, last: 0 },
            startMs: 0,
            endMs: 700,
            keyWords: [0],
          },
          "captions.groups.1": {
            words: { first: 1, last: 3 },
            startMs: 780,
            endMs: 3400,
            keyWords: [2],
          },
        }),
    ],
    [
      "caption_group_chars (25 chars on data look allowing 22)",
      "caption_group_chars",
      (p) =>
        edit(p, {
          "transcript.words.2.roman": "jaanteeeeee",
          "transcript.words.3.roman": "samajhteyyyyy",
          "captions.groups.1.endMs": 3400,
        }),
    ],
    [
      "caption_read_time (15 chars in 650 ms, above 21 chars/s)",
      "caption_read_time",
      (p) =>
        edit(p, {
          "transcript.words.6": word("40", "40", times(6300, 8300, 4800, 6800)),
          "transcript.words.7": word("लाख", "lakh", times(8350, 8500, 6850, 7000)),
          "transcript.words.8": word("jobs", "jobs", times(8550, 8700, 7050, 7200), "en"),
          "transcript.words.9": word("बदलीं", "badli", times(8750, 8900, 7250, 7400)),
          "captions.groups.2.endMs": 6800,
          "captions.groups.3.startMs": 6850,
        }),
    ],
    [
      "dead_stretch (600 ms silent stretch with nothing changing)",
      "dead_stretch",
      (p) =>
        edit(p, {
          "transcript.words.3": word("हैं", "hain", times(3000, 3300, 2500, 2800)),
        }),
    ],
    [
      "no_word_timed_in_gap (number card overlaps transcript gap)",
      "no_word_timed_in_gap",
      (p) =>
        edit(p, {
          "transcript.gaps": [{ cutStartMs: 6110, cutEndMs: 6190, why: "low_confidence" }],
        }),
    ],
    [
      "sound_loud_spacing (two loud sounds 267 ms apart)",
      "sound_loud_spacing",
      (p) =>
        edit(p, {
          sounds: [
            get(p, "sounds.0"),
            {
              id: "S3",
              effect: "whoosh",
              hitMs: 2100,
              gainDb: -6,
              cause: { change: "camera_punch", ref: "M1" },
            },
            get(p, "sounds.1"),
          ],
        }),
    ],
    [
      "sound_no_triple_repeat (pop three times in a row)",
      "sound_no_triple_repeat",
      (p) =>
        edit(p, {
          sounds: [
            get(p, "sounds.0"),
            {
              id: "S3",
              effect: "pop",
              hitMs: 3833,
              gainDb: -6,
              cause: { change: "camera_punch", ref: "M2" },
            },
            {
              id: "S2",
              effect: "pop",
              hitMs: 5733,
              gainDb: -6,
              cause: { change: "cutaway_in", ref: "C1" },
            },
          ],
        }),
    ],
    [
      "final_caption_hold (last caption stops before last heard word)",
      "final_caption_hold",
      (p) =>
        edit(p, {
          "captions.groups.3": { words: { first: 7, last: 8 }, startMs: 5480, endMs: 6800 },
        }),
    ],
    [
      "final_card_hold (last cutaway stops 100 ms early)",
      "final_card_hold",
      (p) => edit(p, { "cutaways.0.endMs": 7400 }),
    ],
  ])("fails only on %s", (_, expectedRule, mutate) => {
    const report = runRules(mutate(BASE_PLAN));
    expect(report.passed).toBe(false);
    expect(report.findings.map((f) => f.rule)).toEqual([expectedRule]);
    expect(report.findings[0]!.atMs).not.toBeNull();
  });

  it("no_word_timed_in_gap flags a caption group with key words that spans a gap", () => {
    const report = runRules(
      edit(BASE_PLAN, {
        "transcript.gaps": [{ cutStartMs: 6110, cutEndMs: 6190, why: "low_confidence" }],
        "captions.groups.3.keyWords": [8],
      }),
    );
    expect(report.passed).toBe(false);
    expect(report.findings).toHaveLength(2);
    expect(report.findings.every((f) => f.rule === "no_word_timed_in_gap")).toBe(true);
    expect(report.findings.some((f) => f.reason.includes("Cutaway C1"))).toBe(true);
    expect(report.findings.some((f) => f.reason.includes("key words"))).toBe(true);
  });

  it("no_word_timed_in_gap flags a number cue inside a gap", () => {
    const report = runRules(
      edit(BASE_PLAN, {
        "transcript.gaps": [{ cutStartMs: 6110, cutEndMs: 6190, why: "low_confidence" }],
        sounds: [
          get(BASE_PLAN, "sounds.0"),
          get(BASE_PLAN, "sounds.1"),
          {
            id: "S3",
            effect: "tick",
            hitMs: 6150,
            gainDb: -6,
            cause: { change: "number_tick", ref: "B2" },
          },
        ],
      }),
    );
    expect(report.passed).toBe(false);
    expect(report.findings).toHaveLength(2);
    expect(report.findings.every((f) => f.rule === "no_word_timed_in_gap")).toBe(true);
    const cueFinding = report.findings.find((f) => f.reason.includes("Sound cue S3"));
    expect(cueFinding).toBeDefined();
    expect(cueFinding!.atMs).toBe(6150);
  });

  it("allows the last caption to end at the last heard word and excludes unheard gaps from dead_stretch", () => {
    // Last word ends at 7400 ms; ending the last caption right there passes.
    const captionAtLastWord = runRules(edit(BASE_PLAN, { "captions.groups.3.endMs": 7400 }));
    expect(captionAtLastWord.passed).toBe(true);
    expect(captionAtLastWord.findings).toEqual([]);

    // Last word and last caption end at 7000 ms, leaving a 500 ms tail (7000..7500).
    const trailingTail = edit(BASE_PLAN, {
      "transcript.words.9": word("बदलीं", "badli", times(8400, 8500, 6900, 7000)),
      "captions.groups.3.endMs": 7000,
      cutaways: [],
      camera: [
        get(BASE_PLAN, "camera.0"),
        get(BASE_PLAN, "camera.1"),
        { id: "M3", atMs: 5700, kind: "crop_cut", scale: 1.06, durationMs: 500 },
      ],
      sounds: [get(BASE_PLAN, "sounds.0")],
    });

    // When that 500 ms tail is NOT marked as unheard, dead_stretch fails.
    const unmarkedTail = runRules(trailingTail);
    expect(unmarkedTail.passed).toBe(false);
    expect(unmarkedTail.findings.map((f) => f.rule)).toEqual(["dead_stretch"]);
    expect(unmarkedTail.findings[0]!.atMs).toBe(7000);

    // When that 500 ms tail IS marked as unheard, both final_caption_hold and dead_stretch pass.
    const unheardTail = runRules(
      edit(trailingTail, {
        "transcript.gaps": [{ cutStartMs: 7000, cutEndMs: 7500, why: "no_words" }],
      }),
    );
    expect(unheardTail.passed).toBe(true);
    expect(unheardTail.findings).toEqual([]);
  });

  it("checks the key word count rule skips typography mode and quiet sounds bypass loud spacing", () => {
    const quietSounds = edit(BASE_PLAN, {
      sounds: [
        get(BASE_PLAN, "sounds.0"),
        {
          id: "S3",
          effect: "tick",
          hitMs: 1950,
          gainDb: -6,
          cause: { change: "number_tick", ref: "B2" },
        },
        {
          id: "S4",
          effect: "click_soft",
          hitMs: 2050,
          gainDb: -6,
          cause: { change: "list_item", ref: "B2" },
        },
        get(BASE_PLAN, "sounds.1"),
      ],
    });
    expect(runRules(quietSounds).passed).toBe(true);
  });
});
