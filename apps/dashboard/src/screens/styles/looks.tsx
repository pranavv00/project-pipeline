"use client";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/parts";

/**
 * The looks for the operator's own footage, each a real edit of one drawn speaker saying the same
 * thing. Samples play while they are on screen, and one button stops them all. They start still
 * for anyone who asked their device for less motion.
 */
export function Looks({ looks }: { looks: { id: string; name: string; summary: string }[] }) {
  const list = useRef<HTMLUListElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => setPlaying(!matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  useEffect(() => {
    if (!playing || !list.current) return;
    const videos = [...list.current.querySelectorAll("video")];
    const seen = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries)
        if (isIntersecting) void (target as HTMLVideoElement).play().catch(() => {});
        else (target as HTMLVideoElement).pause();
    });
    for (const video of videos) seen.observe(video);
    return () => {
      seen.disconnect();
      for (const video of videos) video.pause();
    };
  }, [playing]);
  return (
    <>
      <div className="looks-head">
        <p className="note">
          When you give Studio a clip you filmed, it edits it in one of these. Every sample is the
          same speech, by a drawn speaker.
        </p>
        <Button size="sm" icon={playing ? Pause : Play} onClick={() => setPlaying(!playing)}>
          {playing ? "Pause the samples" : "Play the samples"}
        </Button>
      </div>
      <ul className="style-gallery" role="list" ref={list}>
        {looks.map((look) => (
          <li key={look.id} className="look">
            <span className="sample">
              <video
                src={`/looks/${look.id}.mp4`}
                poster={`/looks/${look.id}.jpg`}
                aria-label={`Sample of the ${look.name} look`}
                muted
                loop
                playsInline
                preload="none"
              />
            </span>
            <b>{look.name}</b>
            <small>{look.summary}</small>
          </li>
        ))}
      </ul>
    </>
  );
}
