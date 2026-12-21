import { Drift, TextureLayer } from "../looks/texture";
import { Fragment } from "react";
import { AbsoluteFill, Freeze, useCurrentFrame } from "remotion";
import { TransitionSeries } from "@remotion/transitions";
import type { RenderInput } from "@studio/core";
import { makeStage } from "../layout/safe-area";
import { CaptionLayer } from "./caption-layer";
import { SceneView, drawsOwnStock, sceneFrames, videoFrames } from "./scene";
import { presentationFor, transitionFrames } from "./transitions";
import { Background } from "./ui";

/**
 * The scenes as a TransitionSeries. Each scene's sequence is lengthened by the
 * overlap into the next one, so every scene still starts on the frame its
 * first line is spoken and the video keeps the voice's length.
 */
function Scenes({ input }: { input: RenderInput }) {
  const { width, height } = sizeOf(input);
  const frames = input.scenes.map((s) => sceneFrames(s, input.fps).durationInFrames);
  const overlaps = input.scenes.map((s, i) => {
    const next = input.scenes[i + 1];
    if (!next) return 0;
    return transitionFrames(next.transition, input.tokens, input.fps, frames[i]!, frames[i + 1]!);
  });
  return (
    <TransitionSeries>
      {input.scenes.map((scene, i) => {
        const next = input.scenes[i + 1];
        const overlap = overlaps[i]!;
        return (
          <Fragment key={scene.id}>
            <TransitionSeries.Sequence
              durationInFrames={frames[i]! + overlap}
              name={`${scene.id} ${scene.component}`}
            >
              <Drift texture={input.texture} seed={scene.seed} frames={frames[i]! + overlap}>
                <SceneView input={input} scene={scene} />
              </Drift>
            </TransitionSeries.Sequence>
            {next && overlap > 0 && next.transition !== "cut" && (
              <TransitionSeries.Transition
                {...presentationFor(
                  next.transition,
                  input.tokens,
                  width,
                  height,
                  overlap,
                  input.texture?.ground,
                )}
              />
            )}
          </Fragment>
        );
      })}
    </TransitionSeries>
  );
}

/** A thin bar along the top of the safe area that fills as the video plays. */
function ProgressBar({ input }: { input: RenderInput }) {
  const frame = useCurrentFrame();
  const stage = makeStage(input.aspect, input.tokens.captions, { withCaptions: true });
  const total = videoFrames(input);
  const c = input.tokens.colors;
  const y = stage.safe.y - 30;
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: stage.safe.x,
          top: y,
          width: stage.safe.w,
          height: 6,
          borderRadius: 3,
          background: `${c.text}22`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: stage.safe.x,
          top: y,
          width: (stage.safe.w * Math.min(frame + 1, total)) / total,
          height: 6,
          borderRadius: 3,
          background: c.accent,
        }}
      />
    </>
  );
}

export function VideoComposition(input: RenderInput) {
  const frame = useCurrentFrame();
  const { width, height } = sizeOf(input);
  const scene =
    input.texture && input.scenes.findLast((s) => sceneFrames(s, input.fps).from <= frame);
  return (
    <AbsoluteFill>
      <Background tokens={input.tokens} width={width} height={height} frame={frame} />
      <Scenes input={input} />
      {input.texture && !(scene && drawsOwnStock(scene.component)) && (
        <TextureLayer texture={input.texture} frame={frame} seed={scene ? scene.seed : undefined} />
      )}
      {input.tokens.look.progress && <ProgressBar input={input} />}
      <CaptionLayer input={input} ms={(frame / input.fps) * 1000} />
    </AbsoluteFill>
  );
}

export interface StillProps extends Record<string, unknown> {
  input: RenderInput;
  sceneId: string;
  /** The frame within the scene, counted from its start. */
  frame: number;
}

/** One scene at one frame, with its captions, for the frame check and thumbnails. */
export function StillComposition({ input, sceneId, frame }: StillProps) {
  const scene = input.scenes.find((s) => s.id === sceneId);
  if (!scene) throw new Error(`no scene ${sceneId} in the render input`);
  const { width, height } = sizeOf(input);
  const at = Math.min(frame, sceneFrames(scene, input.fps).durationInFrames - 1);
  const absolute = sceneFrames(scene, input.fps).from + at;
  return (
    <AbsoluteFill>
      <Background tokens={input.tokens} width={width} height={height} frame={absolute} />
      {/* https://www.remotion.dev/docs/freeze : children see `frame` as the current frame. */}
      <Freeze frame={at}>
        <Drift
          texture={input.texture}
          seed={scene.seed}
          frames={sceneFrames(scene, input.fps).durationInFrames}
        >
          <SceneView input={input} scene={scene} />
        </Drift>
      </Freeze>
      {input.texture && !drawsOwnStock(scene.component) && (
        <TextureLayer texture={input.texture} frame={absolute} seed={scene.seed} />
      )}
      {input.tokens.look.progress && (
        <Freeze frame={absolute}>
          <ProgressBar input={input} />
        </Freeze>
      )}
      <CaptionLayer input={input} ms={scene.startMs + (at / input.fps) * 1000} />
    </AbsoluteFill>
  );
}

function sizeOf(input: RenderInput) {
  return input.aspect === "9:16" ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
}
