import { AbsoluteFill, Freeze, Sequence, useCurrentFrame } from "remotion";
import type { RenderInput } from "@studio/core";
import { CaptionLayer } from "./caption-layer";
import { SceneView, sceneFrames } from "./scene";
import { Background } from "./ui";

export function VideoComposition(input: RenderInput) {
  const frame = useCurrentFrame();
  const { width, height } = sizeOf(input);
  return (
    <AbsoluteFill>
      <Background tokens={input.tokens} width={width} height={height} />
      {input.scenes.map((scene) => {
        const f = sceneFrames(scene, input.fps);
        return (
          <Sequence
            key={scene.id}
            from={f.from}
            durationInFrames={f.durationInFrames}
            name={`${scene.id} ${scene.component}`}
          >
            <SceneView input={input} scene={scene} />
          </Sequence>
        );
      })}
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
  return (
    <AbsoluteFill>
      <Background tokens={input.tokens} width={width} height={height} />
      {/* https://www.remotion.dev/docs/freeze : children see `frame` as the current frame. */}
      <Freeze frame={at}>
        <SceneView input={input} scene={scene} />
      </Freeze>
      <CaptionLayer input={input} ms={scene.startMs + (at / input.fps) * 1000} />
    </AbsoluteFill>
  );
}

function sizeOf(input: RenderInput) {
  return input.aspect === "9:16" ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
}
