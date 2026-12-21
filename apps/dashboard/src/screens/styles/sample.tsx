"use client";
import { Play } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { RenderInput } from "@studio/core";
import { Skeleton } from "../../ui/parts";

// The Remotion player is large, so it loads only when someone asks to watch a sample.
const Preview = dynamic(() => import("./preview").then((m) => m.Preview), {
  ssr: false,
  loading: () => <Skeleton width="100%" height="100%" radius={8} />,
});

// A still frame of the real composition, fetched once the page is idle so it never delays it.
const Still = dynamic(() => import("./preview").then((m) => m.Still), { ssr: false });

/** A style's sample: a still frame until Play is pressed, then the real composition. */
export function Sample({ input, name }: { input: RenderInput; name: string }) {
  const [playing, setPlaying] = useState(false);
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!("requestIdleCallback" in window)) {
      const id = setTimeout(() => setIdle(true), 1200);
      return () => clearTimeout(id);
    }
    const id = window.requestIdleCallback(() => setIdle(true), { timeout: 2500 });
    return () => window.cancelIdleCallback(id);
  }, []);
  const portrait = input.aspect === "9:16";
  return (
    <div className={"sample" + (portrait ? " portrait" : " landscape")}>
      {playing ? (
        <Preview input={input} />
      ) : (
        <button
          className={"sample-poster" + (idle ? " has-still" : "")}
          onClick={() => setPlaying(true)}
          aria-label={"Play the sample for " + name}
        >
          {idle && (
            <span className="sample-still" aria-hidden="true">
              <Still input={input} />
            </span>
          )}
          <span className="sample-play">
            <Play aria-hidden="true" />
          </span>
          <span className="sample-caption">
            Play sample
            <small>{input.aspect} · fictional figures</small>
          </span>
        </button>
      )}
    </div>
  );
}
