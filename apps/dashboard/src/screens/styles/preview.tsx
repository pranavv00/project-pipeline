"use client";
import "./sample-fonts.css";
import { sampleFrame } from "./frame";
import type { RenderInput } from "@studio/core";
import { Player, Thumbnail } from "@remotion/player";
import { VideoComposition } from "@studio/render/compositions";
import { videoFrames } from "@studio/render/scene";

// https://www.remotion.dev/docs/player/player
/** Play the render package's actual scenes without a server browser or external media. */
export function Preview({ input }: { input: RenderInput }) {
  const portrait = input.aspect === "9:16";
  return (
    <Player
      component={VideoComposition}
      inputProps={input}
      durationInFrames={videoFrames(input)}
      fps={input.fps}
      compositionWidth={portrait ? 1080 : 1920}
      compositionHeight={portrait ? 1920 : 1080}
      style={{ width: "100%", height: "100%" }}
      autoPlay
      clickToPlay
      controls
      errorFallback={() => <p>Preview unavailable</p>}
    />
  );
}

// https://www.remotion.dev/docs/player/thumbnail
/** One still frame of the sample, where the chosen scene has settled. */
export function Still({ input, scene }: { input: RenderInput; scene: number }) {
  const portrait = input.aspect === "9:16";
  const frames = videoFrames(input);
  return (
    <Thumbnail
      component={VideoComposition}
      inputProps={input}
      durationInFrames={frames}
      frameToDisplay={Math.min(frames - 1, sampleFrame(input, scene))}
      fps={input.fps}
      compositionWidth={portrait ? 1080 : 1920}
      compositionHeight={portrait ? 1920 : 1080}
      style={{ width: "100%", height: "100%" }}
    />
  );
}
