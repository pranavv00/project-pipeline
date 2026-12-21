import { useMemo } from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { COMPONENT_PROPS, type ComponentId, type RenderInput, type TimedScene } from "@studio/core";
import { makeStage } from "../layout/safe-area";
import type { ComponentDef, SceneContext } from "./component-types";
import { COMPONENTS } from "./components";
import { exitProgress, openingHeadMs } from "./motion";

/** Where a scene sits in frames. Rounded the same way everywhere, so scenes tile the video with no gap. */
export function sceneFrames(scene: Pick<TimedScene, "startMs" | "endMs">, fps: number) {
  const from = Math.round((scene.startMs * fps) / 1000);
  const end = Math.round((scene.endMs * fps) / 1000);
  return { from, durationInFrames: Math.max(1, end - from) };
}

export function videoFrames(input: Pick<RenderInput, "durationMs" | "fps">): number {
  return Math.max(1, Math.round((input.durationMs * input.fps) / 1000));
}

/** The scene on screen at `ms`. */
export function sceneAt(input: RenderInput, ms: number): TimedScene | undefined {
  return input.scenes.find((s) => ms >= s.startMs && ms < s.endMs) ?? input.scenes.at(-1);
}

/** Only kinetic_captions sets the narration itself, so it is the one scene without the caption layer. */
export const drawsOwnCaptions = (component: ComponentId) => component === "kinetic_captions";

export function sceneContext(input: RenderInput, scene: TimedScene): SceneContext {
  const index = input.scenes.findIndex((s) => s.id === scene.id);
  // The opening scene runs ahead of the clock by its head start (motion.ts), so its lines move with it.
  const head = index === 0 ? openingHeadMs(input.tokens) : 0;
  const shift = (ms: number) => ms - scene.startMs + head;
  const next = input.scenes[index + 1];
  return {
    seed: scene.seed,
    actions: scene.actions,
    tokens: input.tokens,
    stage: makeStage(input.aspect, input.tokens.captions, {
      withCaptions: !drawsOwnCaptions(scene.component),
    }),
    fps: input.fps,
    durationInFrames: sceneFrames(scene, input.fps).durationInFrames,
    language: input.language,
    opening: index === 0,
    endsOnCut: next !== undefined && next.transition === "cut",
    lines: input.lines
      .filter((line) => scene.lineIds.includes(line.lineId))
      .map((line) => ({
        ...line,
        startMs: shift(line.startMs),
        endMs: shift(line.endMs),
        words: line.words.map((w) => ({ ...w, startMs: shift(w.startMs), endMs: shift(w.endMs) })),
        captions: line.captions.map((t) => ({
          ...t,
          startMs: shift(t.startMs),
          endMs: shift(t.endMs),
        })),
      })),
  };
}

/**
 * One scene. The frame is relative to the scene's start. Before a hard cut
 * the scene leaves on its own; other transitions are drawn by the series
 * around it (compositions.tsx).
 */
export function SceneView({ input, scene }: { input: RenderInput; scene: TimedScene }) {
  const frame = useCurrentFrame();
  const ctx = useMemo(() => sceneContext(input, scene), [input, scene]);
  const props = useMemo(() => COMPONENT_PROPS[scene.component].parse(scene.props), [scene]);
  // The registry is keyed by id, so the props parsed for this id are the ones its component takes.
  const def = COMPONENTS[scene.component] as unknown as ComponentDef<ComponentId>;
  const out = exitProgress(frame, ctx);
  return (
    <AbsoluteFill
      style={
        out > 0
          ? { opacity: 1 - out, transform: `translateY(${-out * 36}px) scale(${1 - out * 0.02})` }
          : undefined
      }
    >
      <def.View props={props} ctx={ctx} />
    </AbsoluteFill>
  );
}
