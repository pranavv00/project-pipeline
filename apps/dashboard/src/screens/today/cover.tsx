"use client";
import { Clapperboard, Lightbulb, Play } from "lucide-react";
import { useRef, useState } from "react";
import { cx } from "../../ui/parts";
import { compact, sourceWords, type Card } from "./model";

/**
 * A video at its true 9:16 shape: the cover frame, and the render playing on hover or on a tap
 * or key press of its play button. Nothing of the video loads until then (preload="none"). A topic that has no
 * video yet gets a cover set in type: where it came from and why it was picked.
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
  const poster = c.thumbnail ? "/media/" + c.thumbnail + "?size=" + size : undefined;
  const canPlay = play && !!c.render;
  const start = () => {
    const v = video.current;
    if (!v) return;
    void v.play().then(
      () => setPlaying(true),
      () => setPlaying(false),
    );
  };
  const stop = () => {
    const v = video.current;
    if (!v) return;
    v.pause();
    v.currentTime = 0;
    setPlaying(false);
  };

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
      className={cx("cover", "cover-" + size, playing && "playing")}
      onPointerEnter={canPlay ? start : undefined}
      onPointerLeave={canPlay ? stop : undefined}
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
            src={"/media/" + c.render}
            muted
            loop
            playsInline
            preload="none"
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
