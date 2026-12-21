import { FRAME_TOLERANCE_MS, type LookId } from "../footage";
import { RENDER_FPS, RENDER_SIZES, TARGET_LUFS } from "../media";

/**
 * Single typed registry of every craft rule shared by the pure plan checker
 * (`checkPlan`) and the rendered-file checker (`checkRender` / `checkRenderFile`).
 * Both checkers read thresholds and severities from here so a number changes in
 * one place.
 *
 * Rules from the kinoedits kit that CANNOT be measured here (and why):
 *
 * - Sound judged by ear (balance, harshness, naturalness, emotional fit of SFX):
 *   requires human listening (skills inventory 3.5, 4.5; `reel-sound-design`).
 * - Colour accuracy on a phone screen and platform re-compression artifacts:
 *   depend on target display and third-party transcoders (skills inventory 3.6, 4.5).
 * - Readability at 25% preview size and visual legibility over real footage:
 *   perceptual judgment on rendered pixels (skills inventory 2.9, 3.6).
 * - Visual taste and whether a graphic genuinely explains its sentence:
 *   semantic/aesthetic judgment ("a passing check says nothing about how it looks",
 *   skills inventory 1.3 stage 10, 3.2).
 * - Eye contact, facial expression, motion blur, and preserving hands entering the
 *   frame: require video understanding / hand tracking (skills inventory 1.3 stage 8, 3.1).
 * - Perceptual mouth-to-word lip sync and sub-0.4 s one-frame pops:
 *   we measure audio-envelope alignment against the cut file, not visual lip motion
 *   (skills inventory 3.3, 3.6; engine inventory 4.5).
 * - Cutout matte defects (halos, specks, leftover background, flattened hair,
 *   orange/grey skin, crushed blacks): cutout looks are deferred and defects require
 *   matte-aware visual inspection (skills inventory 3.6, 4.5).
 * - Rendered text sizes (28 px floor, 56 px body, 34 px small caps) and pixel-level
 *   occlusion of eyes/mouth/chin by actual glyphs or cards: `EditPlan` carries no
 *   pixel boxes, font metrics, or layout coordinates; these belong in the renderer.
 * - Factual accuracy, primary-source verification, and privacy blurring:
 *   semantic/editorial checks owned by Studio's independent reviewer (skills inventory 3.4).
 * - Hinglish spelling naturalness, WhatsApp feel, and keeping rhythm fillers:
 *   owned by the romaniser (`hinglish/`) and its fixture suite (skills inventory 3.3).
 * - Upcoming-word opacity (~0.25), word-rise animation, and letter-spacing/font-size
 *   animation bans: renderer/component properties not represented in `EditPlan`
 *   (skills inventory 3.3, 6.4).
 * - One idea per beat, setup/payoff visual mirroring, and single-accent harmony:
 *   creative/editorial judgment (skills inventory 1.3 stage 8, 3.2, 6.4).
 * - Canonical platform safe-zone rectangle: kinoedits documents give no unified
 *   numeric top/bottom/left/right safe rectangle (skills inventory 1.3 stage 8, 6.4).
 * - Counter/bar completion on the final frame and absence of cookie banners/nav in
 *   proof inserts: require rendered-frame inspection (skills inventory 3.1, 3.4, 4.5).
 */

export type CraftSubject = "plan" | "render";
export type CraftSeverity = "fail" | "warn";

export interface CraftRuleSpec<TThreshold> {
  /** Slug emitted as `CraftFinding.rule`. */
  readonly id: string;
  readonly subject: CraftSubject;
  readonly severity: CraftSeverity;
  readonly threshold: TThreshold;
  /** Where this rule and threshold come from (inventory section and line). */
  readonly source: string;
  /** One-line description of what the rule checks. */
  readonly description: string;
}

function rule<const TId extends string, const TThreshold>(
  spec: CraftRuleSpec<TThreshold> & { readonly id: TId },
): CraftRuleSpec<TThreshold> & { readonly id: TId } {
  return spec;
}

/**
 * `freezedetect` noise tolerance: 0.001 (about -60 dB, FFmpeg's default).
 * Tuned on a real talking head: a 98 s phone clip of a seated speaker gave no
 * frozen stretch at 0.001. A synthetic still speaker whose only motion is a
 * 200x80 px "mouth" moving 20 px at 4 Hz also passes at 0.001 but is flagged at
 * 0.003, so do not raise it. https://ffmpeg.org/ffmpeg-filters.html#freezedetect
 */
export const DEFAULT_FREEZE_NOISE = 0.001;

export const CRAFT_RULES = {
  // -------------------------------------------------------------------------
  // Plan rules (pure, evaluated over `EditPlan`)

  first_frame_designed: rule({
    id: "first_frame_designed",
    subject: "plan",
    severity: "fail",
    // Speech starting within the opening pad is drawn from frame 0, over the silence before it.
    threshold: { startToleranceMs: FRAME_TOLERANCE_MS, openingPadMs: 120 },
    source: "skills inventory 1.3 stage 8 (L401-402), 3.1 (L1413-1414), 6.3 (L2099)",
    description:
      "Frame 0 carries a caption, title strip, cutaway card, or (for typography looks) opening word.",
  }),

  first_picture_change: rule({
    id: "first_picture_change",
    subject: "plan",
    severity: "fail",
    threshold: { minMs: 1500, maxMs: 3600, wordToleranceMs: FRAME_TOLERANCE_MS },
    source: "skills inventory 3.1 (L1400)",
    description:
      "The first picture change lands between 1.5 s and 3.6 s in, on a spoken word (within one frame).",
  }),

  no_early_card_over_face: rule({
    id: "no_early_card_over_face",
    subject: "plan",
    severity: "fail",
    threshold: { protectedUntilMs: 3000 },
    source: "skills inventory 3.1 (L1398), 6.3 (L2098)",
    description: "No cutaway card appears during the first 3 s while a face is detected in frame.",
  }),

  picture_change_interval: rule({
    id: "picture_change_interval",
    subject: "plan",
    severity: "fail",
    threshold: {
      defaultMaxMs: 2000,
      byLook: { explainer: 3000 } satisfies Partial<Record<LookId, number>>,
    },
    source: "skills inventory 1.3 stage 8 (L383), 3.2 (L1425), 6.3 (L2101)",
    description: "Picture changes occur within the maximum interval allowed for the chosen look.",
  }),

  cutaway_spacing: rule({
    id: "cutaway_spacing",
    subject: "plan",
    severity: "fail",
    threshold: { source: "LOOKS[plan.look.id].cutaways.minGapMs" },
    source: "packages/core/src/footage.ts LOOKS; skills inventory 6.3 (L2101)",
    description: "Consecutive cutaways leave at least the look's minimum gap between them.",
  }),

  cutaway_share: rule({
    id: "cutaway_share",
    subject: "plan",
    severity: "fail",
    threshold: { source: "LOOKS[plan.look.id].cutaways.maxShare" },
    source: "packages/core/src/footage.ts LOOKS; skills inventory 2",
    description: "Total cutaway duration does not exceed the look's maximum share of the edit.",
  }),

  key_word_count: rule({
    id: "key_word_count",
    subject: "plan",
    severity: "fail",
    threshold: { min: 2, max: 4 },
    source: "skills inventory 1.3 stage 8 (L384), 3.3 (L1489)",
    description: "Non-typography captions emphasize between 2 and 4 key words across the clip.",
  }),

  caption_group_size: rule({
    id: "caption_group_size",
    subject: "plan",
    severity: "fail",
    threshold: { source: "LOOKS[plan.look.id].captions.{minWords,maxWords}" },
    source:
      "packages/core/src/footage.ts LOOKS; skills inventory 1.3 stage 8 (L390), 3.3 (L1483), 6.4 (L2111)",
    description: "Each caption group stays within the look's minimum and maximum word count.",
  }),

  caption_group_chars: rule({
    id: "caption_group_chars",
    subject: "plan",
    severity: "fail",
    threshold: { source: "LOOKS[plan.look.id].captions.maxChars" },
    source: "packages/core/src/footage.ts LOOKS; skills inventory 6.4 (L2111)",
    description: "Each caption group's shown text stays within the look's character limit.",
  }),

  caption_read_time: rule({
    id: "caption_read_time",
    subject: "plan",
    severity: "fail",
    threshold: { minDurationMs: 500, maxCharsPerSecond: 21 },
    source:
      "skills inventory 3.6 (L1599, line_unread warning); Studio floor (500 ms min, 21 chars/s max)",
    description: "Each caption group stays on screen long enough to be read.",
  }),

  dead_stretch: rule({
    id: "dead_stretch",
    subject: "plan",
    severity: "fail",
    threshold: { maxMs: 400 },
    source: "skills inventory 2.9 (L896), 3.2 (L1428), 3.6 (L1612)",
    description:
      "No stretch longer than 400 ms (outside transcript gaps) has no spoken word, camera move, or picture/caption change.",
  }),

  no_word_timed_in_gap: rule({
    id: "no_word_timed_in_gap",
    subject: "plan",
    severity: "fail",
    threshold: { forbidOverlap: true },
    source: "skills inventory 4.6 (L1780), 1.4 (L732); engine inventory gap 12 (L1193)",
    description:
      "No word-timed graphic, number card, key-word caption, or number cue overlaps a transcript gap.",
  }),

  sound_loud_spacing: rule({
    id: "sound_loud_spacing",
    subject: "plan",
    severity: "fail",
    threshold: { minGapMs: 500, loudGainDbAbove: -18, quietEffects: ["click_soft", "tick"] },
    source: "skills inventory 1.3 stage 9 (L426), 3.5 (L1564)",
    description: "At most one loud sound effect lands within any 500 ms window.",
  }),

  sound_no_triple_repeat: rule({
    id: "sound_no_triple_repeat",
    subject: "plan",
    severity: "fail",
    threshold: { maxConsecutive: 2 },
    source: "skills inventory 3.5 (L1566), 6.7 (L2168)",
    description: "The same sound effect never plays three times in a row.",
  }),

  final_caption_hold: rule({
    id: "final_caption_hold",
    subject: "plan",
    severity: "fail",
    threshold: { endToleranceMs: FRAME_TOLERANCE_MS },
    source: "skills inventory 1.3 stage 8 (L409), 3.3 (L1488)",
    description:
      "The last caption group holds at least to the end of the last heard word (within one frame).",
  }),

  final_card_hold: rule({
    id: "final_card_hold",
    subject: "plan",
    severity: "fail",
    threshold: { endToleranceMs: FRAME_TOLERANCE_MS },
    source: "skills inventory 1.3 stage 8 (L410), 3.2 (L1432)",
    description: "When a plan uses cutaways, the last card holds to the end (within one frame).",
  }),

  // -------------------------------------------------------------------------
  // Render rules (measured on the rendered MP4)

  render_video_format: rule({
    id: "render_video_format",
    subject: "render",
    severity: "fail",
    threshold: { videoCodec: "h264", pixelFormat: "yuv420p" },
    source:
      "skills inventory 2.9 (L896), 3.6 (L1607); packages/core/src/footage.ts NORMALISED_FORMAT",
    description: "Video stream is H.264 encoded as yuv420p.",
  }),

  render_resolution: rule({
    id: "render_resolution",
    subject: "render",
    severity: "fail",
    threshold: { sizes: RENDER_SIZES },
    source:
      "skills inventory 2.9 (L896); engine inventory 4.5 (L671); packages/core/src/media.ts RENDER_SIZES",
    description:
      "Frame dimensions match the aspect ratio (1080x1920 for 9:16, 1920x1080 for 16:9).",
  }),

  render_constant_fps: rule({
    id: "render_constant_fps",
    subject: "render",
    severity: "fail",
    threshold: { fps: RENDER_FPS, maxFrameDeltaErrorMs: 2, maxMeanFpsError: 0.01 },
    source:
      "skills inventory 2.9 (L896), 3.6 (L1607); engine inventory 4.5 (L672, L685); packages/core/src/media.ts RENDER_FPS",
    description: "Actual frame timestamps run at a constant 30 fps (not header-only).",
  }),

  render_audio_format: rule({
    id: "render_audio_format",
    subject: "render",
    severity: "fail",
    threshold: { audioCodec: "aac", sampleRate: 48000, channels: 2 },
    source:
      "skills inventory 2.9 (L896), 3.6 (L1608); packages/core/src/footage.ts NORMALISED_FORMAT",
    description: "Audio stream is AAC at 48 kHz stereo.",
  }),

  render_av_sync: rule({
    id: "render_av_sync",
    subject: "render",
    severity: "fail",
    threshold: { maxDiffMs: FRAME_TOLERANCE_MS },
    source:
      "skills inventory 1.3 stage 10 (L444), 2.9 (L896), 3.6 (L1609); engine inventory 4.5 (L674)",
    description: "Audio and video stream durations match within one frame (34 ms).",
  }),

  render_loudness: rule({
    id: "render_loudness",
    subject: "render",
    severity: "fail",
    threshold: { targetLufs: TARGET_LUFS, toleranceLu: 1.0 },
    source:
      "skills inventory 1.3 stage 9 (L427), 3.5 (L1575), 6.7 (L2162); engine inventory 4.5 (L675) & gap 22 (L1215); packages/core/src/media.ts TARGET_LUFS",
    description: "Post-mix integrated loudness sits within 1.0 LU of Studio's -14 LUFS target.",
  }),

  render_true_peak: rule({
    id: "render_true_peak",
    subject: "render",
    severity: "fail",
    threshold: { maxDbfs: -1.0 },
    source:
      "skills inventory 1.3 stage 9 (L428), 2.9 (L896), 3.5 (L1577), 6.7 (L2163); engine inventory 4.5 (L676) & gap 22 (L1215)",
    description: "Post-mix true peak does not exceed -1.0 dBFS.",
  }),

  render_black_stretch: rule({
    id: "render_black_stretch",
    subject: "render",
    severity: "fail",
    threshold: { maxDurationSec: 0.4, pixelThreshold: 0.1, pictureThreshold: 0.98 },
    source:
      "skills inventory 2.9 (L896), 3.6 (L1612); engine inventory 4.5 (L685) & gap 23 (L1217)",
    description: "No black stretch lasts longer than 0.4 s (measured via FFmpeg blackdetect).",
  }),

  render_frozen_stretch: rule({
    id: "render_frozen_stretch",
    subject: "render",
    severity: "fail",
    threshold: { maxDurationSec: 0.4, noise: DEFAULT_FREEZE_NOISE },
    source:
      "skills inventory 2.9 (L896), 3.6 (L1612); engine inventory 4.5 (L685) & gap 23 (L1217)",
    description: "No frozen stretch lasts longer than 0.4 s (measured via FFmpeg freezedetect).",
  }),

  render_voice_sync: rule({
    id: "render_voice_sync",
    subject: "render",
    severity: "fail",
    threshold: {
      maxOffsetMs: FRAME_TOLERANCE_MS,
      maxSearchLagMs: 250,
      windowMs: 4000,
      minCorrelation: 0.2,
    },
    source: "skills inventory 3.6 (L1614); engine inventory 4.5 (L685) & gap 22 (L1215)",
    description:
      "Voice audio envelope aligns with the cut file at start, middle, and end within one frame.",
  }),

  render_duration: rule({
    id: "render_duration",
    subject: "render",
    severity: "fail",
    threshold: { maxDiffMs: FRAME_TOLERANCE_MS },
    source: "engine inventory 4.5 (L685); packages/core/src/footage.ts FRAME_TOLERANCE_MS",
    description: "Rendered video length matches the plan's cut duration within one frame.",
  }),
} as const;

/** The longest a look may hold one picture, in ms. */
export function pictureChangeLimitMs(look: LookId): number {
  const { defaultMaxMs, byLook } = CRAFT_RULES.picture_change_interval.threshold;
  return (byLook as Partial<Record<LookId, number>>)[look] ?? defaultMaxMs;
}

export type CraftRuleId = keyof typeof CRAFT_RULES;
export const CRAFT_RULE_LIST = Object.values(CRAFT_RULES);
