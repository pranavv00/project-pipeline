import { EditPlan } from "@studio/core";

/** Minimal valid `EditPlan` used only as `defaultProps` when registering the Reel composition in `Root.tsx`. */
export const DEFAULT_REEL_PLAN: EditPlan = EditPlan.parse({
  schemaVersion: 1,
  clipSha256: "a".repeat(64),
  cut: {
    schemaVersion: 1,
    sourceSha256: "b".repeat(64),
    sourceDurationMs: 2000,
    cutDurationMs: 2000,
    settings: {
      silenceThresholdDb: -32,
      minSilenceMs: 450,
      padMs: 120,
      minKeepMs: 250,
      joinFadeMs: 10,
    },
    kept: [{ sourceStartMs: 0, sourceEndMs: 2000, cutStartMs: 0 }],
    removed: [],
    verified: null,
  },
  transcript: {
    schemaVersion: 1,
    engine: { name: "fixture", model: "default", modelSha256: null },
    language: "hinglish",
    cutDurationMs: 2000,
    words: [
      {
        heard: "एक",
        roman: "ek",
        language: "hi",
        sourceStartMs: 0,
        sourceEndMs: 400,
        cutStartMs: 0,
        cutEndMs: 400,
        confidence: 1,
      },
      {
        heard: "साफ़",
        roman: "saaf",
        language: "hi",
        sourceStartMs: 450,
        sourceEndMs: 1000,
        cutStartMs: 450,
        cutEndMs: 1000,
        confidence: 1,
      },
      {
        heard: "बात",
        roman: "baat",
        language: "hi",
        sourceStartMs: 1050,
        sourceEndMs: 1600,
        cutStartMs: 1050,
        cutEndMs: 1600,
        confidence: 1,
      },
    ],
    gaps: [],
  },
  aspects: ["9:16"],
  framing: [
    {
      schemaVersion: 1,
      aspect: "9:16",
      detector: "centre",
      confidence: 1,
      sourceWidth: 1080,
      sourceHeight: 1920,
      keys: [
        {
          sourceMs: 0,
          crop: { left: 0, top: 0, right: 1, bottom: 1 },
          face: { left: 0.3, top: 0.2, right: 0.7, bottom: 0.48 },
        },
      ],
    },
  ],
  beats: [{ id: "B1", words: { first: 0, last: 2 }, kinds: ["statement"], emphasis: 1 }],
  hook: {
    candidates: [
      {
        sourceStartMs: 0,
        sourceEndMs: 1600,
        firstWords: "ek saaf baat",
        scores: { strength: 0.6, standalone: 0.9, payoff: 0.7, delivery: 0.7 },
        total: 0.7,
        reasons: ["preview default"],
      },
    ],
    chosen: 0,
    title: { first: 0, last: 2 },
    firstCutMs: null,
  },
  look: { id: "minimal", how: "operator", rule: "operator", reason: "default studio preview" },
  captions: {
    mode: "phrase",
    groups: [{ words: { first: 0, last: 2 }, startMs: 0, endMs: 1800, keyWords: [1] }],
  },
  cutaways: [],
  camera: [],
  sounds: [],
  decisions: [
    {
      stage: "look",
      subject: "look",
      choice: "minimal",
      reason: "default studio preview",
      rejected: [],
    },
  ],
});
