"use client";
import type { RenderInput } from "@studio/core";
import { Player } from "@remotion/player";
import { VideoComposition } from "../../../packages/render/src/remotion/compositions";
import { videoFrames } from "../../../packages/render/src/remotion/scene";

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
      style={{ width: "100%", maxWidth: portrait ? 210 : 420 }}
      controls
      errorFallback={() => <p>Preview unavailable</p>}
    />
  );
}
