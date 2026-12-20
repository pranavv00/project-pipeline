import { z } from "zod";
import { AspectRatio } from "./brand";

/** Contracts for what the producer makes: voice, captions, renders, and the frame check. */

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "a 6-digit hex colour");

/**
 * A brand's look. One JSON file per brand in `@studio/render`, read by every
 * component, so two brands never share a design.
 */
export const DesignTokens = z.object({
  name: z.string().min(1),
  colors: z.object({
    background: hexColor,
    surface: hexColor,
    text: hexColor,
    muted: hexColor,
    accent: hexColor,
    accentAlt: hexColor,
    positive: hexColor,
    negative: hexColor,
    captionText: hexColor,
    captionHighlight: hexColor,
    captionBackground: hexColor,
  }),
  fonts: z.object({
    display: z.string().min(1),
    body: z.string().min(1),
    mono: z.string().min(1),
    /** Used for any text with Devanagari in it. Must be a bundled font. */
    devanagari: z.string().min(1),
  }),
  /** Corner radius in pixels at 1080 wide. */
  radius: z.number().min(0).max(80),
  motion: z.object({
    /** A cubic bezier, as CSS would write it. */
    easing: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    enterMs: z.number().positive(),
    staggerMs: z.number().nonnegative(),
  }),
  captions: z.object({
    position: z.enum(["bottom", "middle"]),
    maxWordsPerLine: z.int().min(1).max(8),
    uppercase: z.boolean(),
  }),
  /** The handle shown on end cards and thumbnails. */
  handle: z.string().min(1),
});
export type DesignTokens = z.infer<typeof DesignTokens>;

/** One word as spoken, with when it starts and ends in the finished audio. */
export const SpokenWord = z.object({
  text: z.string().min(1),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
});
export type SpokenWord = z.infer<typeof SpokenWord>;

/**
 * A piece of a line as it is shown, tied to the words it is spoken as.
 * "₹1,000 crore" is one shown token and several spoken words, which is why
 * captions keep digits while the voice says them in words.
 */
export const CaptionToken = z.object({
  text: z.string().min(1),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  /** Numbers, amounts and percentages are highlighted in the captions. */
  highlight: z.boolean().default(false),
});
export type CaptionToken = z.infer<typeof CaptionToken>;

export const VoicedLine = z.object({
  lineId: z.string(),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  /** What the voice was asked to say, after numbers and pronunciations were written out. */
  spokenText: z.string(),
  words: z.array(SpokenWord),
  captions: z.array(CaptionToken),
});
export type VoicedLine = z.infer<typeof VoicedLine>;

/** The narration for a whole script: one audio file and the timing of every line in it. */
export const VoiceTrack = z.object({
  provider: z.string(),
  voiceId: z.string(),
  audioKey: z.string(),
  durationMs: z.number().positive(),
  lines: z.array(VoicedLine).min(1),
});
export type VoiceTrack = z.infer<typeof VoiceTrack>;

export const RenderedVideo = z.object({
  aspect: AspectRatio,
  storageKey: z.string(),
  width: z.int().positive(),
  height: z.int().positive(),
  fps: z.number().positive(),
  durationMs: z.number().positive(),
  videoCodec: z.string(),
  audioCodec: z.string(),
  sizeBytes: z.int().positive(),
  /** Integrated loudness after normalising. The target is -14 LUFS. */
  loudnessLufs: z.number(),
  /** Where each scene sits, so the frame check knows which frame to look at. */
  scenes: z.array(z.object({ sceneId: z.string(), startMs: z.number(), endMs: z.number() })),
});
export type RenderedVideo = z.infer<typeof RenderedVideo>;

export const FRAME_ISSUES = [
  "text_overflow",
  "low_contrast",
  "outside_safe_area",
  "caption_out_of_sync",
  "blank_or_broken",
  "unreadable_text",
  "wrong_script",
] as const;

/** The vision agent's verdict on one frame per scene. */
export const FrameCheck = z.object({
  aspect: AspectRatio,
  scenes: z.array(
    z.object({
      sceneId: z.string(),
      ok: z.boolean(),
      issues: z
        .array(z.object({ kind: z.enum(FRAME_ISSUES), detail: z.string().min(1) }))
        .default([]),
    }),
  ),
});
export type FrameCheck = z.infer<typeof FrameCheck>;

export function frameCheckPassed(check: FrameCheck): boolean {
  return check.scenes.every((scene) => scene.ok && scene.issues.length === 0);
}

/** Pixel sizes each aspect ratio is rendered at. */
export const RENDER_SIZES: Record<AspectRatio, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
};
export const RENDER_FPS = 30;
/** Every video is normalised to this loudness. */
export const TARGET_LUFS = -14;
