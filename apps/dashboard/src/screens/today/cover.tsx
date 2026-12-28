"use client";
import { Clapperboard, Lightbulb, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cx } from "../../ui/parts";
import { compact, sourceWords, type Card } from "./model";

/** The hero rests on this moment of the video, past the opening animation. */
const STILL_S = 1.5;

/**
 * A video at its true 9:16 shape: the cover frame, and the render playing on hover or on a tap
 * or key press of its play button. The hero rests on a frame of the video itself; the small ones load nothing
 * of it until they play. A topic that has no video yet gets a cover set in type: where it came from and why it was picked.
 */
export function Cover({
  card: c,
  size,
  play = true,
}: {
  card: Pick<
    Card,
    "topic" | "thumbnail" | "render" | "source" | "outlier_score" | "velocity" | "score"
  >;
  size: "hero" | "row" | "strip";
  /** Rows are too small to watch; only the hero and the day strip play. */
  play?: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [framed, setFramed] = useState(false);
  const poster = c.thumbnail ? "/media/" + c.thumbnail + "?size=" + size : undefined;
  const canPlay = play && !!c.render;
  const start = () => {
    const v = video.current;
    if (!v) return;
    void v.play().catch(() => {});
  };
  const stop = () => {
    const v = video.current;
    if (!v) return;
    v.pause();
    v.currentTime = size === "hero" ? STILL_S : 0;
  };
  // The frame can arrive before React does, and then no event is left to hear.
  useEffect(() => {
    if (size === "hero") setFramed((video.current?.readyState ?? 0) >= 2);
  }, [size, c.render]);

  if (!c.thumbnail && !c.render && size !== "hero")
    return (
      <div className={cx("cover", "cover-empty", "cover-" + size)} aria-hidden="true">
        {c.source ? <Lightbulb /> : <Clapperboard />}
      </div>
    );
  if (!c.thumbnail && !c.render)
    return (
      <div className={cx("cover", "cover-type", "cover-" + size)} aria-hidden="true">
        <span className="cover-kicker">{c.source ? "Idea" : "Not made yet"}</span>
        {c.source && <span className="cover-source">{sourceWords(c.source)}</span>}
        {c.outlier_score != null && (
          <span className="cover-figure figure">
            {c.outlier_score.toFixed(1)}×<small>its channel&apos;s usual views</small>
          </span>
        )}
        {c.outlier_score == null && c.velocity != null && (
          <span className="cover-figure figure">
            {compact(Math.round(c.velocity))}
            <small>views an hour</small>
          </span>
        )}
      </div>
    );

  return (
    <div
      className={cx("cover", "cover-" + size, playing && "playing", framed && "framed")}
      // A finger also enters and leaves, around the press that the button answers.
      onPointerEnter={canPlay ? (e) => e.pointerType !== "touch" && start() : undefined}
      onPointerLeave={canPlay ? (e) => e.pointerType !== "touch" && stop() : undefined}
    >
      {poster && size === "hero" && (
        <img className="cover-backdrop" src={poster} alt="" decoding="async" />
      )}
      {poster && (
        <img src={poster} alt="" loading={size === "hero" ? "eager" : "lazy"} decoding="async" />
      )}
      {canPlay && (
        <>
          <video
            ref={video}
            src={"/media/" + c.render + (size === "hero" ? "#t=" + STILL_S : "")}
            muted
            loop
            playsInline
            preload={size === "hero" ? "metadata" : "none"}
            onLoadedData={size === "hero" ? () => setFramed(true) : undefined}
            onPlaying={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            aria-label={"Preview of " + c.topic}
          />
          <button
            className="cover-play"
            aria-label={(playing ? "Stop the preview of " : "Play a preview of ") + c.topic}
            aria-pressed={playing}
            onClick={() => (playing ? stop() : start())}
          >
            <Play aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
