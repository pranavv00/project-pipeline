"use client";
import { Play } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";
import type { RenderInput } from "@studio/core";
import { Dialog } from "../../ui/overlays";
import { Skeleton } from "../../ui/parts";

// The Remotion player is large, so it loads only when someone asks to watch a sample.
const Preview = dynamic(() => import("./preview").then((m) => m.Preview), {
  ssr: false,
  loading: () => <Skeleton width="100%" height="100%" radius={8} />,
});

// A still frame of the real composition, fetched once the page is idle so it never delays it.
const Still = dynamic(() => import("./preview").then((m) => m.Still), { ssr: false });

/**
 * One style in the gallery: a still of its sample and its name. Opening it plays the sample large
 * beside everything about the style, passed in as children.
 */
export function StyleTile({
  input,
  scene,
  name,
  line,
  children,
}: {
  input: RenderInput | null;
  scene: number;
  name: string;
  line: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!("requestIdleCallback" in window)) {
      const id = setTimeout(() => setIdle(true), 1200);
      return () => clearTimeout(id);
    }
    const id = window.requestIdleCallback(() => setIdle(true), { timeout: 2500 });
    return () => window.cancelIdleCallback(id);
  }, []);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={name}
      width={880}
      trigger={
        <button className="style-tile" aria-haspopup="dialog">
          <span className="sample">
            {input && idle && (
              <span className="sample-still" aria-hidden="true">
                <Still input={input} scene={scene} />
              </span>
            )}
            <span className="sample-play" aria-hidden="true">
              <Play />
            </span>
          </span>
          <b>{name}</b>
          <small>{line}</small>
        </button>
      }
    >
      <div className="style-open">
        <div className={"sample" + (input?.aspect === "16:9" ? " landscape" : "")}>
          {input ? <Preview input={input} /> : <p>This style has no sample yet.</p>}
        </div>
        <div className="style-about">{children}</div>
      </div>
    </Dialog>
  );
}
