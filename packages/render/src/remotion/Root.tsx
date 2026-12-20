import { Composition, type CalculateMetadataFunction } from "remotion";
import { RENDER_SIZES, RenderInput } from "@studio/core";
import { COMPOSITION_IDS } from "../ids";
import { showcaseInput } from "../samples";
import { loadTokens } from "../tokens";
import { StillComposition, VideoComposition, type StillProps } from "./compositions";
import { loadBundledFonts } from "./fonts";
import { sceneFrames, videoFrames } from "./scene";

void loadBundledFonts();

/**
 * Size, frame rate and length come from the input props, validated here at the
 * boundary: https://www.remotion.dev/docs/calculate-metadata
 */
const videoMetadata: CalculateMetadataFunction<RenderInput> = ({ props }) => {
  const input = RenderInput.parse(props);
  return {
    ...RENDER_SIZES[input.aspect],
    fps: input.fps,
    durationInFrames: videoFrames(input),
    props: input,
  };
};

/**
 * The still is a composition as long as its scene, not a one-frame <Still>:
 * Remotion clamps the current frame to the composition's length, so a frozen
 * frame past 0 needs the room.
 */
const stillMetadata: CalculateMetadataFunction<StillProps> = ({ props }) => {
  const input = RenderInput.parse(props.input);
  const scene = input.scenes.find((s) => s.id === props.sceneId);
  if (!scene) throw new Error(`no scene ${props.sceneId} in the render input`);
  return {
    ...RENDER_SIZES[input.aspect],
    fps: input.fps,
    durationInFrames: sceneFrames(scene, input.fps).durationInFrames,
    props: { ...props, input },
  };
};

const sample = showcaseInput(loadTokens("demo"), "9:16");

export function RemotionRoot() {
  return (
    <>
      <Composition
        id={COMPOSITION_IDS.video}
        component={VideoComposition}
        defaultProps={sample}
        calculateMetadata={videoMetadata}
        width={1080}
        height={1920}
        fps={30}
        durationInFrames={1}
      />
      <Composition
        id={COMPOSITION_IDS.still}
        component={StillComposition}
        defaultProps={{ input: sample, sceneId: "S1", frame: 45 }}
        calculateMetadata={stillMetadata}
        width={1080}
        height={1920}
        fps={30}
        durationInFrames={1}
      />
    </>
  );
}
