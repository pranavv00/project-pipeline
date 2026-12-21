import { execFileSync } from "node:child_process";
import { CaptionTrack, EditPlan, type Beat, type TranscriptWord } from "@studio/core";

/**
 * Generates a synthetic 1080x1920 30 fps H.264 clip (`testsrc2` plus a moving
 * rounded rectangle standing in for a face) with FFmpeg. Never uses operator footage.
 */
export function makeSyntheticCutClip(outputPath: string, durationSec = 8): void {
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    `testsrc2=size=1080x1920:rate=30:duration=${durationSec}`,
    "-f",
    "lavfi",
    "-i",
    `anullsrc=channel_layout=stereo:sample_rate=48000`,
    "-vf",
    // Moving neutral circle standing in for the speaker's face near upper-middle.
    "drawbox=x='420+90*sin(t*1.1)':y='460+35*cos(t*0.9)':w=260:h=340:color=0xdcb89a@0.95:t=fill," +
      "drawbox=x='475+90*sin(t*1.1)':y='575+35*cos(t*0.9)':w=36:h=24:color=0x2a1d17@0.95:t=fill," +
      "drawbox=x='595+90*sin(t*1.1)':y='575+35*cos(t*0.9)':w=36:h=24:color=0x2a1d17@0.95:t=fill," +
      "drawbox=x='515+90*sin(t*1.1)':y='690+35*cos(t*0.9)':w=76:h=16:color=0x8d473b@0.95:t=fill",
    "-t",
    String(durationSec),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "30",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-c:a",
    "aac",
    "-ar",
    "48000",
    "-movflags",
    "+faststart",
    outputPath,
  ]);
}

const w = (
  heard: string,
  roman: string,
  sourceStartMs: number,
  sourceEndMs: number,
  cutStartMs: number,
  cutEndMs: number,
  language: "hi" | "en" = "hi",
) => ({
  heard,
  roman,
  language,
  sourceStartMs,
  sourceEndMs,
  cutStartMs,
  cutEndMs,
  confidence: 0.94,
});

/**
 * Shared 10.5 s source / 8.0 s edit cut list with TWO kept ranges:
 * - range 0: source 500..4000 -> cut 0..3500
 * - range 1: source 5000..9500 -> cut 3500..8000
 */
export const FIXTURE_CUT = {
  schemaVersion: 1 as const,
  sourceSha256: "b".repeat(64),
  sourceDurationMs: 10500,
  cutDurationMs: 8000,
  settings: {
    silenceThresholdDb: -32,
    minSilenceMs: 450,
    padMs: 120,
    minKeepMs: 250,
    joinFadeMs: 10,
  },
  kept: [
    { sourceStartMs: 500, sourceEndMs: 4000, cutStartMs: 0 },
    { sourceStartMs: 5000, sourceEndMs: 9500, cutStartMs: 3500 },
  ],
  removed: [
    { sourceStartMs: 0, sourceEndMs: 500, why: "silence" as const },
    { sourceStartMs: 4000, sourceEndMs: 5000, why: "silence" as const },
    { sourceStartMs: 9500, sourceEndMs: 10500, why: "silence" as const },
  ],
  verified: null,
};

/** THREE framing keys in source time across the two kept ranges. */
export const FIXTURE_FRAMING_9x16 = {
  schemaVersion: 1 as const,
  aspect: "9:16" as const,
  detector: "face" as const,
  confidence: 0.88,
  sourceWidth: 1080,
  sourceHeight: 1920,
  keys: [
    {
      sourceMs: 0,
      crop: { left: 0, top: 0, right: 1, bottom: 1 },
      face: { left: 0.36, top: 0.23, right: 0.68, bottom: 0.43 },
    },
    {
      sourceMs: 2500,
      crop: { left: 0.05, top: 0.02, right: 0.95, bottom: 0.92 },
      face: { left: 0.32, top: 0.22, right: 0.65, bottom: 0.42 },
    },
    {
      sourceMs: 6500,
      crop: { left: 0.1, top: 0.04, right: 0.9, bottom: 0.84 },
      face: { left: 0.38, top: 0.24, right: 0.7, bottom: 0.44 },
    },
  ],
};

/** 16 words across 4 beats matching `FIXTURE_CUT`. */
export const FIXTURE_TRANSCRIPT = {
  schemaVersion: 1 as const,
  engine: { name: "fake", model: "fixture", modelSha256: null },
  language: "hinglish" as const,
  cutDurationMs: 8000,
  words: [
    // Beat 1: question (cut 0..1300, source 500..1800)
    w("क्या", "kya", 500, 780, 0, 280),
    w("आप", "aap", 800, 1080, 300, 580),
    w("जानते", "jaante", 1100, 1480, 600, 980),
    w("हैं", "hain", 1500, 1800, 1000, 1300),
    // Beat 2: list spanning the cut join at 3500 (source 2300..5400, cut 1800..3900)
    w("दो", "do", 2300, 2600, 1800, 2100),
    w("चीज़ें", "cheezein", 2620, 3050, 2120, 2550),
    w("speed", "speed", 3100, 3550, 2600, 3050, "en"),
    w("और", "aur", 3600, 3900, 3100, 3400),
    w("cost", "cost", 5000, 5400, 3500, 3900, "en"),
    // Beat 3: number (source 5900..7700, cut 4400..6200)
    w("AI", "AI", 5900, 6200, 4400, 4700, "en"),
    w("से", "se", 6220, 6420, 4720, 4920),
    w("40", "40", 6450, 6850, 4950, 5350, "en"),
    w("लाख", "lakh", 6900, 7300, 5400, 5800),
    w("बचत", "bachat", 7350, 7700, 5850, 6200),
    // Beat 4: closing statement held to 8000 (source 8100..9200, cut 6600..7700)
    w("यही", "yahi", 8100, 8400, 6600, 6900),
    w("सच", "sach", 8450, 8800, 6950, 7300),
    w("है", "hai", 8850, 9200, 7350, 7700),
  ],
  gaps: [],
};

const FIXTURE_BEATS = [
  { id: "B1", words: { first: 0, last: 3 }, kinds: ["question"], emphasis: 2 },
  {
    id: "B2",
    words: { first: 4, last: 8 },
    kinds: ["list"],
    emphasis: 6,
    items: [
      { words: { first: 6, last: 6 }, label: "speed" },
      { words: { first: 8, last: 8 }, label: "cost" },
    ],
    concepts: [
      { name: "speed", icon: "lightning", word: 6 },
      { name: "cost", icon: "coin", word: 8 },
    ],
  },
  {
    id: "B3",
    words: { first: 9, last: 13 },
    kinds: ["number", "statement"],
    emphasis: 11,
    numbers: [{ words: { first: 11, last: 12 }, value: 40, unit: "lakh", display: "40 lakh" }],
    concepts: [{ name: "ai", icon: "chip", word: 9 }],
  },
  { id: "B4", words: { first: 14, last: 16 }, kinds: ["statement"], emphasis: 15 },
];

/** Valid `minimal` EditPlan with 2 kept ranges, 3 framing keys, cutaways, captions and camera moves. */
export function makeMinimalFixturePlan(): EditPlan {
  return EditPlan.parse({
    schemaVersion: 1,
    clipSha256: "a".repeat(64),
    cut: FIXTURE_CUT,
    transcript: FIXTURE_TRANSCRIPT,
    aspects: ["9:16"],
    framing: [FIXTURE_FRAMING_9x16],
    beats: FIXTURE_BEATS,
    hook: {
      candidates: [
        {
          sourceStartMs: 500,
          sourceEndMs: 1800,
          firstWords: "kya aap jaante hain",
          scores: { strength: 0.82, standalone: 0.9, payoff: 0.72, delivery: 0.68 },
          total: 0.78,
          reasons: ["opens on a direct question"],
        },
      ],
      chosen: 0,
      title: { first: 0, last: 3 },
      firstCutMs: 1000,
    },
    look: {
      id: "minimal",
      how: "operator",
      rule: "operator",
      reason: "fixture test for minimal look",
    },
    captions: {
      mode: "phrase",
      groups: [
        { words: { first: 0, last: 3 }, startMs: 0, endMs: 1300, keyWords: [2] },
        // Explicit gap 1300..1780 for unit testing "nothing in a gap"
        { words: { first: 4, last: 8 }, startMs: 1780, endMs: 3900 },
        { words: { first: 9, last: 13 }, startMs: 4380, endMs: 6200, keyWords: [11] },
        { words: { first: 14, last: 16 }, startMs: 6580, endMs: 7700 },
      ],
    },
    cutaways: [
      { id: "C1", beat: "B2", graphic: "list", startMs: 1800, endMs: 3900, variant: 0 },
      { id: "C2", beat: "B3", graphic: "stat", startMs: 4400, endMs: 6200, variant: 0 },
    ],
    camera: [
      { id: "M1", atMs: 0, kind: "drift", scale: 1.03, durationMs: 3500 },
      { id: "M2", atMs: 3500, kind: "crop_cut", scale: 1.14, durationMs: 3000 },
      { id: "M3", atMs: 6600, kind: "punch", scale: 1.08, durationMs: 500 },
    ],
    sounds: [],
    decisions: [
      {
        stage: "look",
        subject: "look",
        choice: "minimal",
        reason: "fixture test for minimal look",
        rejected: [],
      },
    ],
  });
}

/** Valid `editorial` EditPlan with 2 kept ranges, 3 framing keys, no cutaways and no camera punches. */
export function makeEditorialFixturePlan(): EditPlan {
  return EditPlan.parse({
    schemaVersion: 1,
    clipSha256: "a".repeat(64),
    cut: FIXTURE_CUT,
    transcript: FIXTURE_TRANSCRIPT,
    aspects: ["9:16"],
    framing: [FIXTURE_FRAMING_9x16],
    beats: FIXTURE_BEATS,
    hook: {
      candidates: [
        {
          sourceStartMs: 500,
          sourceEndMs: 1800,
          firstWords: "kya aap jaante hain",
          scores: { strength: 0.82, standalone: 0.9, payoff: 0.72, delivery: 0.68 },
          total: 0.78,
          reasons: ["opens on a direct question"],
        },
      ],
      chosen: 0,
      title: { first: 0, last: 3 },
      firstCutMs: null,
    },
    look: {
      id: "editorial",
      how: "operator",
      rule: "operator",
      reason: "fixture test for editorial look",
    },
    captions: { mode: "typography", groups: [] },
    cutaways: [],
    camera: [],
    sounds: [],
    decisions: [
      {
        stage: "look",
        subject: "look",
        choice: "editorial",
        reason: "fixture test for editorial look",
        rejected: [],
      },
    ],
  });
}

/** Builds a small `word_by_word` caption track reusing `FIXTURE_TRANSCRIPT` for caption unit tests. */
export function makeWordByWordCaptionTrack(): CaptionTrack {
  return CaptionTrack.parse({
    mode: "word_by_word",
    groups: [
      { words: { first: 0, last: 3 }, startMs: 0, endMs: 1300, keyWords: [2] },
      { words: { first: 4, last: 8 }, startMs: 1780, endMs: 3900 },
      { words: { first: 9, last: 13 }, startMs: 4380, endMs: 6200, keyWords: [11] },
      { words: { first: 14, last: 16 }, startMs: 6580, endMs: 7700 },
    ],
  });
}

/** Beat & transcript fixture covering every single graphic in `GRAPHICS`. */
export function makeGraphicBeatFixture(): { beat: Beat; words: TranscriptWord[] } {
  const words = FIXTURE_TRANSCRIPT.words as TranscriptWord[];
  const beat: Beat = {
    id: "B9",
    words: { first: 0, last: 13 },
    kinds: ["number", "compare", "list", "question", "verdict_no"],
    emphasis: 2,
    numbers: [{ words: { first: 11, last: 12 }, value: 40, unit: "lakh", display: "40 lakh" }],
    items: [
      { words: { first: 6, last: 6 }, label: "speed" },
      { words: { first: 8, last: 8 }, label: "cost" },
      { words: { first: 13, last: 13 }, label: "bachat" },
    ],
    comparison: {
      left: { words: { first: 6, last: 6 }, label: "speed" },
      right: { words: { first: 8, last: 8 }, label: "cost" },
    },
    concepts: [
      { name: "speed", icon: "lightning", word: 6 },
      { name: "cost", icon: "coin", word: 8 },
      { name: "ai", icon: "chip", word: 9 },
    ],
  };
  return { beat, words };
}
