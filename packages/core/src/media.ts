import { z } from "zod";
import { AspectRatio, Language } from "./brand";
import { ComponentId } from "./components";
import { SceneTransition, type ScenePlan } from "./scene";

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
    /**
     * Used for Devanagari text when the role's own face has no Devanagari.
     * Must be a bundled font.
     */
    devanagari: z.string().min(1),
    /** A serif for quoted documents. Falls back to the display face. */
    serif: z.string().min(1).optional(),
    /** Devanagari for headlines, when it should differ from `devanagari`. */
    devanagariDisplay: z.string().min(1).optional(),
  }),
  /** Corner radius in pixels at 1080 wide. */
  radius: z.number().min(0).max(80),
  motion: z.object({
    /** A cubic bezier, as CSS would write it. */
    easing: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    enterMs: z.number().positive(),
    staggerMs: z.number().nonnegative(),
    /** How long an element takes to leave before a cut. */
    exitMs: z.number().positive().default(220),
    /** The overlap between two scenes joined by a fade, slide or wipe. */
    transitionMs: z.number().positive().default(360),
  }),
  captions: z.object({
    position: z.enum(["bottom", "middle"]),
    maxWordsPerLine: z.int().min(1).max(8),
    uppercase: z.boolean(),
    /** How a caption line is set apart from the picture. */
    treatment: z.enum(["pill", "band", "outline", "plain"]).default("pill"),
    /** How the word being spoken is marked. */
    activeWord: z.enum(["color", "box", "underline"]).default("underline"),
  }),
  /** The handle shown on end cards and thumbnails. */
  handle: z.string().min(1),
  /**
   * The look's grammar beyond colour and type: what the ground is, how cards
   * and emphasis are drawn. Each style look sets its own, so two styles read
   * differently even before their colours do.
   */
  look: z
    .object({
      /** The ground every scene sits on. */
      background: z.enum(["glow", "plain", "paper", "grid", "editor", "ink"]).default("glow"),
      /** Film grain over everything, 0 for none. */
      grain: z.number().min(0).max(0.2).default(0),
      /** How cards are drawn. */
      card: z.enum(["surface", "outline", "paper", "flat"]).default("surface"),
      /** How an emphasised word in a headline is drawn. */
      emphasis: z.enum(["color", "band", "marker", "underline"]).default("color"),
      /** Headlines in capitals. */
      uppercaseHeadlines: z.boolean().default(false),
      /** A thin bar along the top of the safe area showing how far through the video we are. */
      progress: z.boolean().default(false),
      /** Where a headline sits in the scene's space. */
      anchor: z.enum(["center", "top", "bottom"]).default("center"),
    })
    .default({
      background: "glow",
      grain: 0,
      card: "surface",
      emphasis: "color",
      uppercaseHeadlines: false,
      progress: false,
      anchor: "center",
    }),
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

/** A scene with its place on the timeline, worked out from the voice track. */
export const TimedScene = z.object({
  id: z.string(),
  component: ComponentId,
  props: z.record(z.string(), z.unknown()),
  transition: SceneTransition,
  lineIds: z.array(z.string()).min(1),
  startMs: z.number().nonnegative(),
  endMs: z.number().positive(),
});
export type TimedScene = z.infer<typeof TimedScene>;

/**
 * Everything the Remotion composition needs to draw one video. It is purely
 * visual: the render driver mixes the voice and music in afterwards, which
 * lets it render scene by scene and resume after a crash.
 */
export const RenderInput = z.object({
  aspect: AspectRatio,
  fps: z.number().positive(),
  durationMs: z.number().positive(),
  language: Language,
  tokens: DesignTokens,
  captionStyle: z.enum(["word_by_word", "phrase_block"]),
  scenes: z.array(TimedScene).min(1),
  /** The burned-in captions: every line with its timed tokens. */
  lines: z.array(VoicedLine).min(1),
});
export type RenderInput = z.infer<typeof RenderInput>;

/**
 * Places each scene on the timeline. A scene starts when its first line
 * starts and runs until the next scene starts, so the picture never goes
 * empty between lines. The first scene starts at zero and the last one runs
 * to the end of the audio.
 */
export function timeScenes(plan: ScenePlan, voice: VoiceTrack): TimedScene[] {
  const lineStart = new Map(voice.lines.map((line) => [line.lineId, line.startMs]));
  const starts = plan.scenes.map((scene, index) => {
    const first = scene.lineIds[0]!;
    const start = lineStart.get(first);
    if (start === undefined) {
      throw new Error(
        `scene ${scene.id} speaks line ${first}, which the voice track does not have`,
      );
    }
    return index === 0 ? 0 : start;
  });
  return plan.scenes.map((scene, index) => {
    const startMs = starts[index]!;
    const endMs = starts[index + 1] ?? voice.durationMs;
    if (endMs <= startMs) {
      throw new Error(`scene ${scene.id} would have no time on screen (${startMs} to ${endMs} ms)`);
    }
    return {
      id: scene.id,
      component: scene.component,
      props: scene.props,
      transition: scene.transition,
      lineIds: scene.lineIds,
      startMs,
      endMs,
    };
  });
}
