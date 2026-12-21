import { z } from "zod";
import { AspectRatio, Language } from "./brand";
import { ComponentId, SceneTransition } from "./components";
import { TimedAction } from "./cues";
import { DesignTokens, Texture } from "./look-pack";
import { anchorMatches, type ScenePlan } from "./scene";

/** Contracts for what the producer makes: voice, captions, renders, and the frame check. */

export { DesignTokens } from "./look-pack";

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
  timing: z.enum(["model", "aligned", "estimated"]).default("model").optional(),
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
  "mistimed",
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
  actions: z.array(TimedAction).default([]).optional(),
  seed: z.int().nonnegative().default(0).optional(),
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
 * A scene from elsewhere in the film, with what it needs to be drawn as it was
 * there: its own look, and the lines spoken over it on its own clock.
 */
export const QuotedScene = z.object({
  scene: TimedScene,
  tokens: DesignTokens,
  texture: Texture.optional(),
  lines: z.array(VoicedLine).default([]),
});
export type QuotedScene = z.infer<typeof QuotedScene>;

/**
 * Everything the Remotion composition needs to draw one video. It is purely
 * visual: the render driver mixes the voice and music in afterwards, which
 * lets it render scene by scene and resume after a crash.
 */
export const RenderInput = z.object({
  chapterId: z
    .string()
    .regex(/^C\d+$/)
    .optional(),
  texture: Texture.optional(),
  aspect: AspectRatio,
  fps: z.number().positive(),
  durationMs: z.number().positive(),
  language: Language,
  tokens: DesignTokens,
  captionStyle: z.enum(["word_by_word", "phrase_block"]),
  scenes: z.array(TimedScene).min(1),
  /** Scenes of other chapters that a flash_montage here shows a frame of. */
  quoted: z.array(QuotedScene).max(16).optional(),
  /** The burned-in captions: every line with its timed tokens. */
  lines: z.array(VoicedLine).min(1),
});
export type RenderInput = z.infer<typeof RenderInput>;

function anchorStarts(line: VoicedLine, word: string): number[] {
  if (!line.captions.length)
    return line.words
      .filter((token) => anchorMatches(token.text, word))
      .map((token) => token.startMs);

  // Captions preserve the script spelling but can group several spoken words, such as ₹12 crore.
  return line.captions.flatMap((caption) => {
    const display = caption.text.split(/\s+/);
    return display.flatMap((token, index) => {
      if (!anchorMatches(token, word)) return [];
      if (index === 0) return [caption.startMs];
      const spoken = line.words.find(
        (entry) =>
          entry.startMs >= caption.startMs &&
          entry.endMs <= caption.endMs &&
          anchorMatches(entry.text, word),
      );
      return spoken ? [spoken.startMs] : [];
    });
  });
}

/**
 * Places each scene on the timeline. A scene starts when its first line
 * starts and runs until the next scene starts, so the picture never goes
 * empty between lines. The first scene starts at zero and the last one runs
 * to the end of the audio.
 */
export function timeScenes(plan: ScenePlan, voice: VoiceTrack): TimedScene[] {
  const lines = new Map(voice.lines.map((l) => [l.lineId, l]));
  const starts = plan.scenes.map((scene, index) => {
    const first = scene.lineIds[0]!;
    const start = lines.get(first)?.startMs;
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
      seed:
        scene.seed ?? [...scene.id].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 0),
      actions: (scene.anchors ?? [])
        .map((anchor) => {
          const line = lines.get(anchor.lineId);
          if (!line || !scene.lineIds.includes(anchor.lineId))
            throw new Error(scene.id + " does not speak " + anchor.lineId);
          const atMs = anchorStarts(line, anchor.word)[anchor.occurrence - 1];
          if (atMs === undefined)
            throw new Error(
              anchor.lineId + " does not say " + anchor.word + " occurrence " + anchor.occurrence,
            );
          if (atMs < startMs || atMs >= endMs)
            throw new Error(`${scene.id} anchor ${anchor.word} falls outside the scene`);
          return { action: anchor.action, atMs: atMs - startMs };
        })
        .sort((a, b) => a.atMs - b.atMs),
      component: scene.component,
      props: scene.props,
      transition: scene.transition,
      lineIds: scene.lineIds,
      startMs,
      endMs,
    };
  });
}
