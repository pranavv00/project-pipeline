import { useMemo } from "react";
import { AbsoluteFill, Freeze, useCurrentFrame } from "remotion";
import {
  COMPONENT_PROPS,
  RENDER_SIZES,
  type ComponentId,
  type RenderInput,
  type TimedScene,
} from "@studio/core";
import { makeStage } from "../layout/safe-area";
import { Drift, TextureLayer } from "../looks/texture";
import type { ComponentDef, SceneContext } from "./component-types";
import { COMPONENTS } from "./components";
import { exitProgress, openingHeadMs } from "./motion";
import { Background } from "./ui";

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

/** A montage shows pictures that carry their own stock, so the film's must not lie over them too. */
export const drawsOwnStock = (component: ComponentId) => component === "flash_montage";

export function sceneContext(
  input: RenderInput,
  scene: TimedScene,
  { quoted = false }: { quoted?: boolean } = {},
): SceneContext {
  const index = input.scenes.findIndex((s) => s.id === scene.id);
  // The opening scene runs ahead of the clock by its head start (motion.ts), so its lines move with it.
  const opening = index === 0 && !quoted;
  const head = opening ? openingHeadMs(input.tokens) : 0;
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
    opening,
    quote: (sceneId, frame) => <Quote input={input} sceneId={sceneId} frame={frame} />,
    stock: (frame) =>
      input.texture && <TextureLayer texture={input.texture} frame={frame} seed={scene.seed} />,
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

/** A frozen frame of another scene, on its own ground and stock but without its captions. */
function Quote({ input, sceneId, frame }: { input: RenderInput; sceneId: string; frame: number }) {
  const own = input.scenes.find((s) => s.id === sceneId);
  const quoted =
    input.quoted?.find((q) => q.scene.id === sceneId) ??
    (own && { scene: own, tokens: input.tokens, texture: input.texture, lines: input.lines });
  if (!quoted) throw new Error(`flash_montage shows ${sceneId}, which the render input lacks`);
  if (quoted.scene.component === "flash_montage")
    throw new Error("flash_montage cannot show another flash_montage");
  const { scene, texture } = quoted;
  const { from, durationInFrames } = sceneFrames(scene, input.fps);
  const at = Math.min(frame, durationInFrames - 1);
  const { width, height } = RENDER_SIZES[input.aspect];
  const view: RenderInput = { ...input, ...quoted, texture, scenes: [scene], quoted: undefined };
  return (
    <AbsoluteFill>
      <Background tokens={quoted.tokens} width={width} height={height} frame={from + at} />
      <Freeze frame={at}>
        <Drift texture={texture} seed={scene.seed} frames={durationInFrames}>
          <SceneView input={view} scene={scene} quoted />
        </Drift>
      </Freeze>
      {texture && <TextureLayer texture={texture} frame={from + at} seed={scene.seed} />}
    </AbsoluteFill>
  );
}

/**
 * One scene. The frame is relative to the scene's start. Before a hard cut
 * the scene leaves on its own; other transitions are drawn by the series
 * around it (compositions.tsx).
 */
export function SceneView({
  input,
  scene,
  quoted,
}: {
  input: RenderInput;
  scene: TimedScene;
  quoted?: boolean;
}) {
  const frame = useCurrentFrame();
  const ctx = useMemo(() => sceneContext(input, scene, { quoted }), [input, scene, quoted]);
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
