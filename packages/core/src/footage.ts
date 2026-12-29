import { z } from "zod";
import { AspectRatio, Language } from "./brand";
import { words as wordsOf } from "./text";

/**
 * Contracts for footage mode: editing a clip the operator filmed of themself
 * into a finished reel. Every decision about an edit (what is kept, what is
 * said and when, what each sentence means, the hook, the look, the captions,
 * the camera and the sounds) lives in one `EditPlan`. Rendering reads the plan
 * and decides nothing.
 *
 * Times are whole milliseconds on one of two timelines, branded so they cannot
 * be mixed: `SourceMs` is time in the clip as filmed, `CutMs` is time in the
 * edited video. The cut list is the only map between them, and it is hard cuts
 * only, so every moment of the edit comes from exactly one moment of the clip.
 */

/** The version every footage artifact below carries. Bump it on a breaking change. */
export const FOOTAGE_SCHEMA_VERSION = 1;
const schemaVersion = z.literal(FOOTAGE_SCHEMA_VERSION);

/** Where a video's picture and words come from: written and voiced by Studio, or filmed by the operator. */
export const VideoOrigin = z.enum(["generated", "footage"]);
export type VideoOrigin = z.infer<typeof VideoOrigin>;

/** A time in the clip as filmed, in whole milliseconds from its first frame. */
export const SourceMs = z.int().nonnegative().brand<"SourceMs">();
export type SourceMs = z.infer<typeof SourceMs>;

/** A time in the edited video, in whole milliseconds from its first frame. */
export const CutMs = z.int().nonnegative().brand<"CutMs">();
export type CutMs = z.infer<typeof CutMs>;

/** A lowercase hex SHA-256 digest of a file's bytes. */
export const Sha256 = z.string().regex(/^[0-9a-f]{64}$/, "64 lowercase hex characters");
export type Sha256 = z.infer<typeof Sha256>;

const text = z.string().trim().min(1);
const unit = z.number().min(0).max(1);
const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/, "lowercase letters, digits, - and _");
/** One frame at 30 fps, rounded up: the tolerance for anything measured off a file. */
export const FRAME_TOLERANCE_MS = 34;

type Issues = z.RefinementCtx;
function issue(ctx: Issues, path: (string | number)[], message: string) {
  ctx.addIssue({ code: "custom", path, message });
}

// ---------------------------------------------------------------------------
// The source clip

/** The operator's statement that a clip is theirs to publish. No clip enters without it. */
export const OwnershipDeclaration = z.strictObject({
  /** The operator filmed it, or owns every right in it. */
  ownFootage: z.literal(true),
  declaredBy: z.literal("operator"),
  declaredAt: z.iso.datetime({ offset: true }),
  /** The file's own name as the operator gave it: a local file, never a URL or a path. */
  fileName: text
    .max(255)
    .refine((name) => !/[\\/]/.test(name) && !/^[a-z][a-z0-9+.-]*:/i.test(name), {
      message: "a bare file name, not a path or a URL",
    }),
});
export type OwnershipDeclaration = z.infer<typeof OwnershipDeclaration>;

/** How a clip's picture is encoded for brightness: ordinary video, or one of the two HDR curves. */
export const ColourTransfer = z.enum(["sdr", "hlg", "pq", "unknown"]);
export type ColourTransfer = z.infer<typeof ColourTransfer>;

/** What probing the original file found, before anything was changed. */
export const ClipProbe = z
  .strictObject({
    container: text,
    videoCodec: text,
    /** Null when the file has no sound. */
    audioCodec: text.nullable(),
    /** Pixel size as stored. */
    codedWidth: z.int().positive(),
    codedHeight: z.int().positive(),
    /** Rotation the player applies, from the file's display matrix. */
    rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
    /** Pixel size as a viewer sees it, after rotation and pixel aspect. */
    width: z.int().positive(),
    height: z.int().positive(),
    durationMs: z.int().positive(),
    frameRate: z.strictObject({
      average: z.number().positive(),
      /** True when frame times are uneven, as phones record. */
      variable: z.boolean(),
    }),
    pixelFormat: text,
    transfer: ColourTransfer,
    bitDepth: z.int().min(8).max(16),
    /** Null when the file has no sound. */
    audio: z
      .strictObject({ sampleRate: z.int().positive(), channels: z.int().positive() })
      .nullable(),
    sizeBytes: z.int().positive(),
  })
  .refine((p) => (p.audioCodec === null) === (p.audio === null), {
    message: "audioCodec and audio must both be present or both be null",
    path: ["audio"],
  });
export type ClipProbe = z.infer<typeof ClipProbe>;

/** What every clip is turned into before editing: constant 30 fps H.264 SDR, 48 kHz AAC. */
export const NORMALISED_FORMAT = {
  fps: 30,
  videoCodec: "h264",
  pixelFormat: "yuv420p",
  colour: "bt709",
  audioCodec: "aac",
  audioSampleRate: 48000,
} as const;

/** The normalised copy every later stage reads. Source time is time in this file. */
export const NormalisedClip = z.strictObject({
  storageKey: text,
  sha256: Sha256,
  width: z.int().positive(),
  height: z.int().positive(),
  fps: z.literal(NORMALISED_FORMAT.fps),
  durationMs: z.int().positive(),
});
export type NormalisedClip = z.infer<typeof NormalisedClip>;

/** The `source_clip` artifact: the operator's clip, who declared it, and its normalised copy. */
export const SourceClip = z
  .strictObject({
    schemaVersion,
    declaration: OwnershipDeclaration,
    original: z.strictObject({ storageKey: text, sha256: Sha256, probe: ClipProbe }),
    normalised: NormalisedClip,
  })
  .refine(
    (c) =>
      Math.abs(c.normalised.durationMs - c.original.probe.durationMs) <= 3 * FRAME_TOLERANCE_MS,
    { message: "normalising must keep the clip's length", path: ["normalised", "durationMs"] },
  );
export type SourceClip = z.infer<typeof SourceClip>;

/** Why intake refused a clip. Each is final for that file: no retry changes it. */
export const INTAKE_REFUSALS = [
  "not_a_local_file",
  "unreadable",
  "no_video",
  "no_audio",
  "no_speech",
  "too_short",
  "too_long",
  "unsupported",
  /** Another brand already has this clip, and one clip never goes to two brands. */
  "other_brand",
] as const;
/** Intake's answer when a clip cannot be edited, with a sentence the operator can act on. */
export const IntakeRefusal = z.strictObject({ reason: z.enum(INTAKE_REFUSALS), detail: text });
export type IntakeRefusal = z.infer<typeof IntakeRefusal>;

// ---------------------------------------------------------------------------
// The cut list

/** One stretch of the clip that is kept, and where it starts in the edit. */
export const KeptRange = z.strictObject({
  sourceStartMs: SourceMs,
  sourceEndMs: SourceMs,
  cutStartMs: CutMs,
});
export type KeptRange = z.infer<typeof KeptRange>;

/** Why a stretch of the clip was removed. */
export const CUT_REASONS = [
  /** Quiet for at least the minimum silence. */
  "silence",
  /** Speech too short to keep between two silences. */
  "short_fragment",
  /** The operator asked for it out (a retake, a stumble). */
  "operator_drop",
  /** Outside the part of the clip chosen for the reel. */
  "outside_window",
] as const;
export const CutReason = z.enum(CUT_REASONS);
export type CutReason = z.infer<typeof CutReason>;

/** One stretch of the clip that is removed, and why. */
export const Removal = z.strictObject({
  sourceStartMs: SourceMs,
  sourceEndMs: SourceMs,
  why: CutReason,
  detail: text.optional(),
});
export type Removal = z.infer<typeof Removal>;

/** The settings a silence cut was made with, kept so the cut can be explained and repeated. */
export const CutSettings = z.strictObject({
  silenceThresholdDb: z.number().max(0),
  minSilenceMs: z.int().positive(),
  /** Speech kept on each side of a silence. */
  padMs: z.int().nonnegative(),
  minKeepMs: z.int().positive(),
  /** Audio fade at each join, inside the kept range, so a hard cut does not click. */
  joinFadeMs: z.int().nonnegative().max(50),
});
export type CutSettings = z.infer<typeof CutSettings>;

/**
 * The `cut_list` artifact: which parts of the normalised clip are kept, in
 * order, and why everything else was removed. Kept and removed ranges tile the
 * clip exactly. Joins are hard cuts, so the edit is the kept ranges end to end.
 */
export const CutList = z
  .strictObject({
    schemaVersion,
    /** The normalised clip this list cuts. */
    sourceSha256: Sha256,
    sourceDurationMs: z.int().positive(),
    cutDurationMs: z.int().positive(),
    settings: CutSettings,
    kept: z.array(KeptRange).min(1),
    removed: z.array(Removal),
    /** What the cut file measured, or null before it is made. */
    verified: z
      .strictObject({
        outputSha256: Sha256,
        outputDurationMs: z.int().positive(),
        /** The largest distance found between a planned join and a cut in the file. */
        maxJoinErrorMs: z
          .int()
          .nonnegative()
          .max(2 * FRAME_TOLERANCE_MS),
      })
      .nullable(),
  })
  .superRefine((list, ctx) => {
    let cut = 0;
    list.kept.forEach((range, i) => {
      if (range.sourceEndMs <= range.sourceStartMs)
        issue(ctx, ["kept", i], "a kept range must end after it starts");
      if (range.cutStartMs !== cut)
        issue(ctx, ["kept", i, "cutStartMs"], `must be ${cut}: the end of the ranges before it`);
      cut = range.cutStartMs + range.sourceEndMs - range.sourceStartMs;
    });
    if (list.cutDurationMs !== cut)
      issue(ctx, ["cutDurationMs"], `must be ${cut}: the kept ranges end to end`);
    const tiles = [
      ...list.kept.map((r) => ({ start: r.sourceStartMs, end: r.sourceEndMs, at: "kept" })),
      ...list.removed.map((r) => ({ start: r.sourceStartMs, end: r.sourceEndMs, at: "removed" })),
    ].sort((a, b) => a.start - b.start);
    let edge = 0;
    for (const tile of tiles) {
      if (tile.end <= tile.start) issue(ctx, [tile.at], "a range must end after it starts");
      if (tile.start !== edge) {
        issue(
          ctx,
          [tile.at],
          tile.start < edge
            ? `ranges overlap at ${tile.start} ms`
            : `nothing says what happens to ${edge} to ${tile.start} ms`,
        );
      }
      edge = Math.max(edge, tile.end);
    }
    if (edge !== list.sourceDurationMs)
      issue(
        ctx,
        ["sourceDurationMs"],
        `kept and removed ranges end at ${edge} ms, not the clip's end`,
      );
    const keptInOrder = list.kept.every(
      (r, i) => i === 0 || r.sourceStartMs >= list.kept[i - 1]!.sourceEndMs,
    );
    if (!keptInOrder) issue(ctx, ["kept"], "kept ranges must be in clip order");
    if (
      list.verified &&
      Math.abs(list.verified.outputDurationMs - list.cutDurationMs) > FRAME_TOLERANCE_MS
    )
      issue(ctx, ["verified", "outputDurationMs"], "the cut file's length does not match the list");
  });
export type CutList = z.infer<typeof CutList>;

/** Where a moment of the edit comes from in the clip. */
export function cutToSource(list: Pick<CutList, "kept">, at: number): SourceMs {
  const range =
    list.kept.findLast((r) => r.cutStartMs <= at) ??
    (() => {
      throw new RangeError(`${at} ms is before the edit starts`);
    })();
  const offset = at - range.cutStartMs;
  if (offset > range.sourceEndMs - range.sourceStartMs)
    throw new RangeError(`${at} ms is after the edit ends`);
  return (range.sourceStartMs + offset) as SourceMs;
}

/** Where a moment of the clip lands in the edit, or null when it was cut out. */
export function sourceToCut(list: Pick<CutList, "kept">, at: number): CutMs | null {
  const range = list.kept.find((r) => r.sourceStartMs <= at && at <= r.sourceEndMs);
  return range ? ((range.cutStartMs + at - range.sourceStartMs) as CutMs) : null;
}

// ---------------------------------------------------------------------------
// The transcript

/** The language a single word was spoken in. Hinglish is a sentence property, not a word one. */
export const WordLanguage = z.enum(["hi", "en", "other"]);
export type WordLanguage = z.infer<typeof WordLanguage>;

const DEVANAGARI = /[\u0900-\u097F]/u;

/** One spoken word, timed on both timelines, as heard and as it is shown. */
export const TranscriptWord = z
  .strictObject({
    /** As the recogniser wrote it: Devanagari for Hindi, Latin for English. */
    heard: text,
    /** As it is shown on screen: Roman letters only, with the house spelling. */
    roman: text.refine((s) => !DEVANAGARI.test(s), "Roman letters only, no Devanagari"),
    language: WordLanguage,
    sourceStartMs: SourceMs,
    sourceEndMs: SourceMs,
    cutStartMs: CutMs,
    cutEndMs: CutMs,
    confidence: unit,
    /** True when the operator corrected the text. Times are never corrected. */
    corrected: z.boolean().default(false),
  })
  .superRefine((w, ctx) => {
    if (w.cutEndMs <= w.cutStartMs) issue(ctx, ["cutEndMs"], "a word must end after it starts");
    if (w.cutEndMs - w.cutStartMs !== w.sourceEndMs - w.sourceStartMs)
      issue(ctx, ["sourceEndMs"], "a word lasts as long in the clip as in the edit");
  });
export type TranscriptWord = z.infer<typeof TranscriptWord>;

/** Why a stretch of speech has no word times. No word-timed graphic may sit inside one. */
export const TRANSCRIPT_GAPS = ["no_words", "repetition", "low_confidence", "cue_only"] as const;
/** A stretch of the edit where speech was heard but no word can be trusted. */
export const TranscriptGap = z.strictObject({
  cutStartMs: CutMs,
  cutEndMs: CutMs,
  why: z.enum(TRANSCRIPT_GAPS),
  detail: text.optional(),
});
export type TranscriptGap = z.infer<typeof TranscriptGap>;

/** The `transcript` artifact: every word of the cut, in order, with the stretches that could not be heard. */
export const Transcript = z
  .strictObject({
    schemaVersion,
    engine: z.strictObject({
      name: text,
      model: text,
      /** Null only for the offline fake. */
      modelSha256: Sha256.nullable(),
    }),
    language: Language,
    /** The edit this transcript was made from. */
    cutDurationMs: z.int().positive(),
    words: z.array(TranscriptWord).min(1),
    gaps: z.array(TranscriptGap),
  })
  .superRefine((t, ctx) => {
    t.words.forEach((w, i) => {
      if (w.cutEndMs > t.cutDurationMs) issue(ctx, ["words", i], "a word runs past the edit's end");
      const before = t.words[i - 1];
      if (before && w.cutStartMs < before.cutEndMs)
        issue(ctx, ["words", i], "words must be in order and must not overlap");
      if (before && w.sourceStartMs < before.sourceEndMs)
        issue(ctx, ["words", i], "words must be in clip order too");
    });
    t.gaps.forEach((g, i) => {
      if (g.cutEndMs <= g.cutStartMs || g.cutEndMs > t.cutDurationMs)
        issue(ctx, ["gaps", i], "a gap must end after it starts, inside the edit");
      if (t.words.some((w) => w.cutStartMs < g.cutEndMs && w.cutEndMs > g.cutStartMs))
        issue(ctx, ["gaps", i], "a gap has no word times: no word may fall inside it");
    });
  });
export type Transcript = z.infer<typeof Transcript>;

// ---------------------------------------------------------------------------
// Beats: what each sentence means

/** A run of transcript words, by index, first and last included. */
export const WordSpan = z
  .strictObject({ first: z.int().nonnegative(), last: z.int().nonnegative() })
  .refine((s) => s.first <= s.last, { message: "first must not be after last", path: ["last"] });
export type WordSpan = z.infer<typeof WordSpan>;

/** What a sentence does. A beat may do several; the first one leads its graphic and sound. */
export const BEAT_KINDS = [
  "question",
  "number",
  "compare",
  "list",
  "process",
  "verdict_no",
  "verdict_yes",
  "emphasis",
  "statement",
] as const;
export const BeatKind = z.enum(BEAT_KINDS);
export type BeatKind = z.infer<typeof BeatKind>;

/** A number as spoken: its words, its value, and how it is shown. */
export const SpokenNumber = z.strictObject({
  words: WordSpan,
  value: z.number().finite(),
  /** "%", "lakh", "crore", "rupees", "years". */
  unit: text.max(16).optional(),
  /** How it is shown, made only of its own spoken words and its value's digits. */
  display: text.max(24),
});
export type SpokenNumber = z.infer<typeof SpokenNumber>;

/** One side of a comparison or one item of a list: its words and a short label made of them. */
export const SpokenItem = z.strictObject({ words: WordSpan, label: text.max(24) });
export type SpokenItem = z.infer<typeof SpokenItem>;

/** An idea a sentence names that has an icon, such as money or time. */
export const Concept = z.strictObject({ name: slug, icon: slug, word: z.int().nonnegative() });
export type Concept = z.infer<typeof Concept>;

/** One sentence or thought, as a run of words, with what it means. */
export const Beat = z
  .strictObject({
    id: z.string().regex(/^B\d+$/, "B1, B2, ..."),
    words: WordSpan,
    kinds: z
      .array(BeatKind)
      .min(1)
      .refine((k) => new Set(k).size === k.length, "each kind once"),
    /** The one word that carries the sentence, by transcript index. */
    emphasis: z.int().nonnegative().nullable(),
    numbers: z.array(SpokenNumber).default([]),
    /** The items of a list or the steps of a process, in spoken order. */
    items: z.array(SpokenItem).default([]),
    comparison: z.strictObject({ left: SpokenItem, right: SpokenItem }).nullable().default(null),
    concepts: z.array(Concept).default([]),
  })
  .superRefine((b, ctx) => {
    if (b.kinds.includes("number") && b.numbers.length === 0)
      issue(ctx, ["numbers"], "a number beat names its number");
    if ((b.kinds.includes("list") || b.kinds.includes("process")) && b.items.length < 2)
      issue(ctx, ["items"], "a list or process beat names at least two items");
    if (b.kinds.includes("compare") && !b.comparison)
      issue(ctx, ["comparison"], "a compare beat names both sides");
  });
export type Beat = z.infer<typeof Beat>;

/** The result of reading the transcript for meaning, before a look is chosen. */
export interface SpeechAnalysis {
  beats: Beat[];
  hookCandidates: HookCandidate[];
}

// ---------------------------------------------------------------------------
// Hook

/** How strongly a sentence could open the reel, each from 0 to 1. */
export const HookScores = z.strictObject({
  /** Would it stop a scroll in the first two seconds: a question, a number, a claim. */
  strength: unit,
  /** Does it make sense with nothing before it. */
  standalone: unit,
  /** Does the rest of the clip answer it. */
  payoff: unit,
  /** Energy and clarity of the delivery, from the audio. */
  delivery: unit,
});
export type HookScores = z.infer<typeof HookScores>;

/** A sentence the reel could open on. Timed in the clip, so it survives a narrower cut. */
export const HookCandidate = z.strictObject({
  sourceStartMs: SourceMs,
  sourceEndMs: SourceMs,
  firstWords: text.max(80),
  scores: HookScores,
  total: unit,
  reasons: z.array(text).min(1),
});
export type HookCandidate = z.infer<typeof HookCandidate>;

/** How the reel opens: the candidates weighed, the one chosen, and its title strip. */
export const Hook = z
  .strictObject({
    candidates: z.array(HookCandidate).min(1),
    chosen: z.int().nonnegative(),
    /** Three to six spoken words shown as a title strip over the opening, or none. */
    title: WordSpan.nullable(),
    /** The first picture change, on the hook's tension word. */
    firstCutMs: CutMs.nullable(),
  })
  .superRefine((h, ctx) => {
    if (h.chosen >= h.candidates.length)
      issue(ctx, ["chosen"], "must point at one of the candidates");
    if (h.title) {
      const count = h.title.last - h.title.first + 1;
      if (count < 3 || count > 6) issue(ctx, ["title"], "a title strip is 3 to 6 spoken words");
    }
  });
export type Hook = z.infer<typeof Hook>;

// ---------------------------------------------------------------------------
// Looks

/** The looks that need no cutout of the speaker. A plan may name only these. */
export const NO_CUTOUT_LOOKS = [
  "minimal",
  "editorial",
  "data",
  "explainer",
  "yellow",
  "collage",
  "kinetic",
  "tape",
  "chat",
  "marker",
] as const;
/** Looks that wait for a subject cutout. A plan cannot name one. */
export const LATER_LOOKS = [
  "billboard",
  "cinematic",
  "layercut",
  "marquee",
  "monitors",
  "retro",
  "threed",
  "wine",
] as const;
export const LookId = z.enum(NO_CUTOUT_LOOKS);
export type LookId = z.infer<typeof LookId>;

/** How a look shows the spoken words. */
export const CAPTION_MODES = [
  /** A caption track, words lit as they are spoken. */
  "word_by_word",
  /** A caption track, a whole phrase at a time, no word-by-word pop. */
  "phrase",
  /** The look's own type carries every word; there is no separate track. */
  "typography",
] as const;
export const CaptionMode = z.enum(CAPTION_MODES);
export type CaptionMode = z.infer<typeof CaptionMode>;

/** How a look wants the words grouped. */
export const CaptionRules = z.strictObject({
  mode: CaptionMode,
  minWords: z.int().min(1),
  maxWords: z.int().min(1).max(8),
  maxChars: z.int().min(8).max(40),
  /** How long before its first word a group appears. */
  leadMs: z.int().min(0).max(200),
});
export type CaptionRules = z.infer<typeof CaptionRules>;

/** What a look is and what it needs. */
export interface LookSpec {
  /** One line: what it looks like. */
  summary: string;
  /** Always false: the looks that need a cutout are not in this table. */
  needsCutout: false;
  aspects: readonly AspectRatio[];
  captions: CaptionRules;
  /** Designed cards: the most of the runtime they may take, and the least gap between two. */
  cutaways: { maxShare: number; minGapMs: number };
  /** Beats the look needs to make sense, by kind. Absent means none. */
  requires: Partial<Record<BeatKind, number>>;
  /**
   * The kit's own finished output of this look, read in place for comparison,
   * never copied. Null for a look designed in Studio.
   */
  reference: string | null;
}

/**
 * The looks. The first six take their numbers from the kit's style modules and
 * skills (skills inventory section 2, engine inventory section 3). The last four
 * were designed in Studio from docs/research/trending-edits.md.
 */
export const LOOKS: Record<LookId, LookSpec> = {
  minimal: {
    summary: "Warm restrained talking head, thin white phrases, alternating crops, paper cutaways",
    needsCutout: false,
    aspects: ["9:16"],
    captions: { mode: "phrase", minWords: 1, maxWords: 5, maxChars: 26, leadMs: 40 },
    cutaways: { maxShare: 0.28, minGapMs: 2200 },
    requires: {},
    reference: "Edited-video/styles/reel-a-minimal.mp4",
  },
  editorial: {
    summary: "Cream page, tilted footage card, every word set large as it is spoken",
    needsCutout: false,
    aspects: ["9:16"],
    captions: { mode: "typography", minWords: 1, maxWords: 8, maxChars: 40, leadMs: 0 },
    cutaways: { maxShare: 0, minGapMs: 0 },
    requires: {},
    reference: "Edited-video/styles/reel-a-editorial.mp4",
  },
  data: {
    summary: "Dark graph-paper stage, counting numbers and proportional charts over the speaker",
    needsCutout: false,
    aspects: ["9:16"],
    captions: { mode: "word_by_word", minWords: 2, maxWords: 4, maxChars: 22, leadMs: 40 },
    cutaways: { maxShare: 0.4, minGapMs: 1500 },
    requires: { number: 1 },
    reference: "Edited-video/styles/reel-a-data.mp4",
  },
  explainer: {
    summary: "Cream diagram panel above the speaker, one diagram per sentence",
    needsCutout: false,
    aspects: ["9:16"],
    captions: { mode: "word_by_word", minWords: 2, maxWords: 5, maxChars: 22, leadMs: 40 },
    cutaways: { maxShare: 1, minGapMs: 0 },
    requires: {},
    reference: "Edited-video/styles/reel-a-explainer.mp4",
  },
  yellow: {
    summary: "Room shots, pale-yellow graph-paper cutaways and giant neon punch words",
    needsCutout: false,
    aspects: ["9:16"],
    captions: { mode: "word_by_word", minWords: 2, maxWords: 3, maxChars: 18, leadMs: 40 },
    cutaways: { maxShare: 0.27, minGapMs: 2500 },
    requires: {},
    reference: "Edited-video/styles/reel-a-yellow.mp4",
  },
  collage: {
    summary: "Torn paper, taped photo card, drawn maps and figures, paper-strip captions",
    needsCutout: false,
    aspects: ["9:16"],
    captions: { mode: "phrase", minWords: 2, maxWords: 4, maxChars: 22, leadMs: 40 },
    cutaways: { maxShare: 0.5, minGapMs: 2500 },
    requires: {},
    reference: "Edited-video/styles/reel-a-collage.mp4",
  },
  kinetic: {
    summary:
      "Flat-colour posters, every spoken word stretched to fill the space beside the speaker",
    needsCutout: false,
    aspects: ["9:16"],
    captions: { mode: "typography", minWords: 1, maxWords: 8, maxChars: 40, leadMs: 0 },
    cutaways: { maxShare: 0, minGapMs: 0 },
    requires: {},
    reference: null,
  },
  tape: {
    summary:
      "Camcorder tape: scan lines, running counter, tracking error on each cut, blue menu cards",
    needsCutout: false,
    aspects: ["9:16"],
    captions: { mode: "phrase", minWords: 1, maxWords: 4, maxChars: 24, leadMs: 40 },
    cutaways: { maxShare: 0.3, minGapMs: 2500 },
    requires: {},
    reference: null,
  },
  chat: {
    summary:
      "The speaker in a call window, their words arriving as a message thread with attachments",
    needsCutout: false,
    aspects: ["9:16"],
    captions: { mode: "phrase", minWords: 1, maxWords: 6, maxChars: 32, leadMs: 40 },
    cutaways: { maxShare: 0.4, minGapMs: 2000 },
    requires: {},
    reference: null,
  },
  marker: {
    summary: "Untouched footage with pen loops, underlines and doodles, notebook pages for cards",
    needsCutout: false,
    aspects: ["9:16"],
    captions: { mode: "word_by_word", minWords: 1, maxWords: 4, maxChars: 24, leadMs: 40 },
    cutaways: { maxShare: 0.35, minGapMs: 2200 },
    requires: {},
    reference: null,
  },
};

/** Which look a plan uses, and how it was chosen. */
export const LookChoice = z.strictObject({
  id: LookId,
  how: z.enum(["operator", "rule"]),
  /** The rule that matched, or "operator". */
  rule: text,
  reason: text,
});
export type LookChoice = z.infer<typeof LookChoice>;

// ---------------------------------------------------------------------------
// Captions

/** One caption on screen: a run of transcript words and when it shows. The words are its only text. */
export const CaptionGroup = z
  .strictObject({
    words: WordSpan,
    startMs: CutMs,
    endMs: CutMs,
    /** Words given the strongest emphasis, by transcript index, inside the group. */
    keyWords: z.array(z.int().nonnegative()).default([]),
  })
  .superRefine((g, ctx) => {
    if (g.endMs <= g.startMs) issue(ctx, ["endMs"], "a caption must end after it starts");
    if (g.keyWords.some((k) => k < g.words.first || k > g.words.last))
      issue(ctx, ["keyWords"], "a key word must be one of the group's words");
  });
export type CaptionGroup = z.infer<typeof CaptionGroup>;

/** Every caption of the edit, in order. Empty when the look's type carries the words. */
export const CaptionTrack = z.strictObject({ mode: CaptionMode, groups: z.array(CaptionGroup) });
export type CaptionTrack = z.infer<typeof CaptionTrack>;

// ---------------------------------------------------------------------------
// Framing and camera

/** A box in a frame, each edge from 0 to 1 of the frame's width or height. */
export const Box = z
  .strictObject({ left: unit, top: unit, right: unit, bottom: unit })
  .refine((b) => b.left < b.right && b.top < b.bottom, "a box must have size");
export type Box = z.infer<typeof Box>;

/** Where the crop for one aspect sits at one moment of the clip, and where the face is inside it. */
export const FramingKey = z.strictObject({
  sourceMs: SourceMs,
  /** The crop window in the normalised clip, from 0 to 1 of its width and height. */
  crop: Box,
  /** The face inside the cropped picture, from 0 to 1 of the crop; null when none was found. */
  face: Box.nullable(),
});
export type FramingKey = z.infer<typeof FramingKey>;

/** The `framing` artifact for one aspect: the crop over time, in clip time, held between keys. */
export const FramingTrack = z
  .strictObject({
    schemaVersion,
    aspect: AspectRatio,
    detector: z.enum(["face", "motion", "centre"]),
    confidence: unit,
    sourceWidth: z.int().positive(),
    sourceHeight: z.int().positive(),
    keys: z.array(FramingKey).min(1),
  })
  .superRefine((f, ctx) => {
    if (f.keys[0]!.sourceMs !== 0) issue(ctx, ["keys", 0, "sourceMs"], "the first key is at 0");
    const [w, h] = f.aspect === "9:16" ? [9, 16] : [16, 9];
    f.keys.forEach((k, i) => {
      if (i > 0 && k.sourceMs <= f.keys[i - 1]!.sourceMs)
        issue(ctx, ["keys", i, "sourceMs"], "keys must be in time order");
      const ratio =
        ((k.crop.right - k.crop.left) * f.sourceWidth) /
        ((k.crop.bottom - k.crop.top) * f.sourceHeight);
      if (Math.abs(ratio - w / h) > 0.01 * (w / h))
        issue(ctx, ["keys", i, "crop"], `the crop must be ${f.aspect}`);
    });
  });
export type FramingTrack = z.infer<typeof FramingTrack>;

/** A camera move the look makes on the footage. */
export const CameraMove = z.strictObject({
  id: z.string().regex(/^M\d+$/, "M1, M2, ..."),
  atMs: CutMs,
  /** punch: a quick push in and release; crop_cut: a hard cut to a tighter crop; drift: a slow push. */
  kind: z.enum(["punch", "crop_cut", "drift"]),
  scale: z.number().min(1).max(1.3),
  durationMs: z.int().positive(),
});
export type CameraMove = z.infer<typeof CameraMove>;

// ---------------------------------------------------------------------------
// Cutaways

/** The designed graphics a look can draw for a beat. */
export const GRAPHICS = [
  "stat",
  "question",
  "compare",
  "tiles",
  "flow",
  "stamp",
  "accent",
  "big_type",
  "list",
] as const;
export const Graphic = z.enum(GRAPHICS);
export type Graphic = z.infer<typeof Graphic>;

/** A designed card or diagram drawn for one beat. */
export const Cutaway = z
  .strictObject({
    id: z.string().regex(/^C\d+$/, "C1, C2, ..."),
    beat: z.string().regex(/^B\d+$/),
    graphic: Graphic,
    startMs: CutMs,
    endMs: CutMs,
    /** A fixed choice among the look's variants of this graphic, so a rebuild draws the same. */
    variant: z.int().nonnegative(),
  })
  .refine((c) => c.endMs > c.startMs, {
    message: "a cutaway must end after it starts",
    path: ["endMs"],
  });
export type Cutaway = z.infer<typeof Cutaway>;

// ---------------------------------------------------------------------------
// Sound

/** The synthesised effects. None is a recording. */
export const SOUND_EFFECTS = [
  "pop",
  "click",
  "click_soft",
  "tick",
  "whoosh",
  "whoosh_short",
  "impact",
  "riser",
  "sparkle",
] as const;
export const SoundEffect = z.enum(SOUND_EFFECTS);
export type SoundEffect = z.infer<typeof SoundEffect>;

/** The picture changes a sound can belong to. Every sound has one: no sound without a visible cause. */
export const PICTURE_CHANGES = [
  "hook_cut",
  "cutaway_in",
  "cutaway_out",
  "number_tick",
  "number_land",
  "list_item",
  "verdict",
  "camera_punch",
] as const;
export const PictureChange = z.enum(PICTURE_CHANGES);
export type PictureChange = z.infer<typeof PictureChange>;

/** One effect: what it is, when its transient lands, how loud, and the picture change it belongs to. */
export const SoundCue = z.strictObject({
  id: z.string().regex(/^S\d+$/, "S1, S2, ..."),
  effect: SoundEffect,
  /** When the transient lands, not when the file starts: one frame after the picture changes. */
  hitMs: CutMs,
  /** Gain against the effect's own level, never above it. */
  gainDb: z.number().min(-60).max(0),
  cause: z.strictObject({
    change: PictureChange,
    /** The beat, cutaway or camera move that makes the change. */
    ref: z.string().regex(/^[BCM]\d+$/),
  }),
});
export type SoundCue = z.infer<typeof SoundCue>;

/** Which effect goes with which picture change, at what gain. A missing change plays nothing. */
export type SoundTable = Partial<Record<PictureChange, { effect: SoundEffect; gainDb: number }>>;

// ---------------------------------------------------------------------------
// The plan

/** One decision the plan builder made, with what it rejected, so every choice can be explained. */
export const PlanDecision = z.strictObject({
  stage: z.enum(["window", "hook", "beat", "look", "caption", "cutaway", "camera", "sound"]),
  /** What it was about: a beat id, a cutaway id, "look". */
  subject: text,
  choice: text,
  reason: text,
  rejected: z.array(text).default([]),
});
export type PlanDecision = z.infer<typeof PlanDecision>;

/** True when every word of a display string is one of the spoken words, or a digit run of the value, and a negative value shows its sign. */
function madeOfSpoken(display: string, spoken: string[], value?: number): boolean {
  if (
    value !== undefined &&
    value < 0 &&
    !/[-−]\s*[₹$]?\s*\d|minus|negative|\brin\b|ऋण/iu.test(display)
  )
    return false;
  const allowed = new Set(spoken.flatMap((w) => wordsOf(w)));
  if (value !== undefined) allowed.add(String(Math.abs(value)).replace(/\D/g, ""));
  return wordsOf(display.replace(/(\d),(?=\d)/g, "$1")).every((w) => allowed.has(w));
}

/**
 * The `edit_plan` artifact: the whole edit, renderer-independent. The cut,
 * the transcript in cut time, what each sentence means, the hook, the look,
 * the captions, the framing, the camera, the cutaways, the sounds, and a
 * record of every choice.
 */
export const EditPlan = z
  .strictObject({
    schemaVersion,
    /** The source clip artifact's original file digest. */
    clipSha256: Sha256,
    cut: CutList,
    transcript: Transcript,
    aspects: z.array(AspectRatio).min(1),
    framing: z.array(FramingTrack).min(1),
    beats: z.array(Beat).min(1),
    hook: Hook,
    look: LookChoice,
    captions: CaptionTrack,
    cutaways: z.array(Cutaway).default([]),
    camera: z.array(CameraMove).default([]),
    sounds: z.array(SoundCue).default([]),
    decisions: z.array(PlanDecision).min(1),
  })
  .superRefine((plan, ctx) => {
    const { cut, transcript } = plan;
    const words = transcript.words;
    const n = words.length;
    const end = cut.cutDurationMs;
    const inWords = (span: WordSpan, path: (string | number)[]) => {
      if (span.last >= n) issue(ctx, path, `word ${span.last} is past the transcript's ${n} words`);
      return span.last < n;
    };
    const inEdit = (at: number, path: (string | number)[]) => {
      if (at > end) issue(ctx, path, `${at} ms is past the edit's end at ${end} ms`);
    };
    const spoken = (span: WordSpan) => words.slice(span.first, span.last + 1).map((w) => w.roman);

    // The transcript belongs to this cut, on both timelines.
    if (transcript.cutDurationMs !== end)
      issue(ctx, ["transcript", "cutDurationMs"], "the transcript was made from a different cut");
    words.forEach((w, i) => {
      if (sourceToCut(cut, w.sourceStartMs) !== w.cutStartMs)
        issue(
          ctx,
          ["transcript", "words", i],
          "the word's clip time and edit time disagree with the cut",
        );
    });

    // Beats cover every word once, in order.
    let next = 0;
    const beatIds = new Set<string>();
    plan.beats.forEach((b, i) => {
      const path = ["beats", i];
      if (beatIds.has(b.id)) issue(ctx, [...path, "id"], `duplicate beat id ${b.id}`);
      beatIds.add(b.id);
      if (b.words.first !== next) issue(ctx, [...path, "words"], `must start at word ${next}`);
      next = b.words.last + 1;
      if (!inWords(b.words, [...path, "words"])) return;
      const inside = (k: number) => k >= b.words.first && k <= b.words.last;
      if (b.emphasis !== null && !inside(b.emphasis))
        issue(ctx, [...path, "emphasis"], "the emphasis is one of the beat's words");
      const items = [...b.items, ...(b.comparison ? [b.comparison.left, b.comparison.right] : [])];
      for (const [j, part] of [...b.numbers, ...items].entries()) {
        if (!inside(part.words.first) || !inside(part.words.last))
          issue(ctx, [...path, "words"], `part ${j} uses words outside the beat`);
        else if (
          !madeOfSpoken(
            "display" in part ? part.display : part.label,
            spoken(part.words),
            "value" in part ? part.value : undefined,
          )
        )
          issue(ctx, [...path, "words"], `part ${j} shows words that were not spoken`);
      }
      b.concepts.forEach((c, j) => {
        if (!inside(c.word))
          issue(ctx, [...path, "concepts", j], "a concept's word is in the beat");
      });
    });
    if (next !== n) issue(ctx, ["beats"], `beats must cover all ${n} words, they stop at ${next}`);

    // The hook opens the edit.
    const chosen = plan.hook.candidates[plan.hook.chosen];
    if (chosen && words[0] && chosen.sourceStartMs !== words[0].sourceStartMs)
      issue(ctx, ["hook", "chosen"], "the edit must open on the chosen hook's first word");
    if (plan.hook.title && inWords(plan.hook.title, ["hook", "title"])) {
      const firstBeat = plan.beats[0]!.words;
      if (plan.hook.title.first < firstBeat.first || plan.hook.title.last > firstBeat.last)
        issue(ctx, ["hook", "title"], "the title strip is words of the opening sentence");
    }
    if (plan.hook.firstCutMs !== null) inEdit(plan.hook.firstCutMs, ["hook", "firstCutMs"]);

    // The look lays out every aspect asked for, and every aspect is framed.
    const look = LOOKS[plan.look.id];
    for (const aspect of plan.aspects) {
      if (!look.aspects.includes(aspect))
        issue(ctx, ["aspects"], `${plan.look.id} has no ${aspect} layout`);
      if (!plan.framing.some((f) => f.aspect === aspect))
        issue(ctx, ["framing"], `no framing for ${aspect}`);
    }
    plan.framing.forEach((f, i) => {
      if (f.keys.at(-1)!.sourceMs > cut.sourceDurationMs)
        issue(ctx, ["framing", i], "a framing key is past the clip's end");
    });

    // Captions are transcript words, in order, shown while they are spoken.
    if (plan.captions.mode !== look.captions.mode)
      issue(ctx, ["captions", "mode"], `${plan.look.id} shows words as ${look.captions.mode}`);
    if (plan.captions.mode === "typography" && plan.captions.groups.length)
      issue(
        ctx,
        ["captions", "groups"],
        "a look whose type carries the words has no caption track",
      );
    let lastWord = -1;
    let lastEnd = 0;
    plan.captions.groups.forEach((g, i) => {
      const path = ["captions", "groups", i];
      if (!inWords(g.words, [...path, "words"])) return;
      if (g.words.first <= lastWord)
        issue(ctx, [...path, "words"], "groups must not share or reorder words");
      if (g.startMs < lastEnd) issue(ctx, [...path, "startMs"], "groups must not overlap in time");
      const first = words[g.words.first]!;
      const last = words[g.words.last]!;
      if (g.startMs > first.cutStartMs || first.cutStartMs - g.startMs > 200)
        issue(
          ctx,
          [...path, "startMs"],
          "a group shows at most 200 ms before its first word, never after",
        );
      if (g.endMs < last.cutEndMs)
        issue(ctx, [...path, "endMs"], "a group stays until its last word ends");
      inEdit(g.endMs, [...path, "endMs"]);
      lastWord = g.words.last;
      lastEnd = g.endMs;
    });

    // Cutaways draw a beat that carries what they show, one at a time.
    const cutawayIds = new Set<string>();
    const needs: Partial<Record<Graphic, (b: Beat) => boolean>> = {
      stat: (b) => b.numbers.length > 0,
      compare: (b) => b.comparison !== null,
      tiles: (b) => b.items.length >= 2,
      flow: (b) => b.items.length >= 2,
      list: (b) => b.items.length >= 2,
    };
    let cutawayEnd = 0;
    plan.cutaways.forEach((c, i) => {
      const path = ["cutaways", i];
      cutawayIds.add(c.id);
      const beat = plan.beats.find((b) => b.id === c.beat);
      if (!beat) issue(ctx, [...path, "beat"], `no beat ${c.beat}`);
      else if (needs[c.graphic] && !needs[c.graphic]!(beat))
        issue(ctx, [...path, "graphic"], `${c.beat} has nothing for a ${c.graphic} to show`);
      if (c.startMs < cutawayEnd) issue(ctx, [...path, "startMs"], "cutaways must not overlap");
      inEdit(c.endMs, [...path, "endMs"]);
      cutawayEnd = c.endMs;
    });

    const moveIds = new Set(plan.camera.map((m) => m.id));
    plan.camera.forEach((m, i) => inEdit(m.atMs + m.durationMs, ["camera", i]));

    // Every sound belongs to something on screen.
    plan.sounds.forEach((s, i) => {
      const path = ["sounds", i];
      inEdit(s.hitMs, [...path, "hitMs"]);
      const known = { B: beatIds, C: cutawayIds, M: moveIds }[s.cause.ref[0] as "B" | "C" | "M"];
      if (!known.has(s.cause.ref))
        issue(ctx, [...path, "cause"], `nothing on screen is ${s.cause.ref}`);
    });
  });
export type EditPlan = z.infer<typeof EditPlan>;

// ---------------------------------------------------------------------------
// Craft checks

/** One finding of a craft check, with the rule it broke and where. */
export const CraftFinding = z.strictObject({
  /** A rule id from the checks registry, such as `caption_group_size`. */
  rule: slug,
  severity: z.enum(["fail", "warn"]),
  reason: text,
  atMs: CutMs.nullable(),
});
export type CraftFinding = z.infer<typeof CraftFinding>;

/** The `craft_check` artifact: the craft rules run as code over a plan or a rendered file. */
export const CraftReport = z
  .strictObject({
    schemaVersion,
    subject: z.enum(["plan", "render"]),
    passed: z.boolean(),
    findings: z.array(CraftFinding),
  })
  .refine((r) => r.passed === !r.findings.some((f) => f.severity === "fail"), {
    message: "a report passes exactly when no finding fails",
    path: ["passed"],
  });
export type CraftReport = z.infer<typeof CraftReport>;

// ---------------------------------------------------------------------------
// Seams between the pure steps, so each is built and tested on its own

/** Reads a transcript for meaning: beats and hook candidates. Pure. */
export type AnalyseSpeech = (transcript: Pick<Transcript, "words">) => SpeechAnalysis;

/** Groups transcript words into captions for a look's rules. Pure. */
export type GroupCaptions = (transcript: Transcript, rules: CaptionRules) => CaptionTrack;

/**
 * Chooses a look from what the speech does, unless the operator named one,
 * among the looks the renderer can draw today. Pure.
 */
export type ChooseLook = (
  analysis: SpeechAnalysis,
  requested: LookId | null,
  available: readonly LookId[],
) => LookChoice;

/** Everything the plan builder is given; it decides the rest and records why. */
export interface EditPlanInput {
  clip: SourceClip;
  cut: CutList;
  transcript: Transcript;
  framing: FramingTrack[];
  analysis: SpeechAnalysis;
  look: LookChoice;
  captions: CaptionTrack;
  sounds: SoundTable;
  /** 0 the first time; a send-back or a failed frame check asks again with the next number. */
  revision: number;
  /** What the reviewer or frame check said was wrong, for a revision above 0. */
  feedback: string | null;
}

/** Builds a valid plan, or says why one cannot be built. Pure. */
export type BuildEditPlan = (
  input: EditPlanInput,
) => { ok: true; plan: EditPlan } | { ok: false; reason: string };

/** Runs the craft rules over a plan. Pure. */
export type CheckPlan = (plan: EditPlan) => CraftReport;
