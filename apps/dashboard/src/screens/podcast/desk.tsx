"use client";
import { useRef, useState } from "react";
import type { Podcast } from "../../podcasts";
import { Button } from "../../ui/parts";
import { EditDesk } from "./edit-desk";
import { clock, seatName, shares, STEPS, strip } from "./model";

export function PodcastDesk({ podcasts }: { podcasts: Podcast[] }) {
  return (
    <EditDesk
      noun="podcast"
      items={podcasts}
      steps={STEPS}
      hint="One camera that stays still, both faces in view, up to 3 hours."
      summary={(p) => {
        const cuts = p.shots.length - 1;
        return `${clock(p.durationMs)} long, ${cuts} ${cuts === 1 ? "cut" : "cuts"}`;
      }}
      finished={(p, first) => <Film podcast={p} open={first} />}
    />
  );
}

/** The finished edit: the film, then one strip of its cuts. Pressing it plays from that shot. */
function Film({
  podcast: p,
  open,
}: {
  podcast: Extract<Podcast, { state: "done" }>;
  open: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [shown, setShown] = useState(open);
  const [at, setAt] = useState(0);
  if (!shown)
    return (
      <Button className="watch" onClick={() => setShown(true)}>
        Watch it
      </Button>
    );
  const now = Math.max(
    0,
    p.shots.findLastIndex((s) => s.startMs <= at),
  );
  const go = (index: number) => {
    const shot = p.shots[index];
    if (!video.current || !shot) return;
    video.current.currentTime = shot.startMs / 1000;
    setAt(shot.startMs);
    void video.current.play().catch(() => {});
  };
  return (
    <div className="edit">
      <video
        ref={video}
        src={"/api/podcast/" + p.id}
        controls
        playsInline
        preload="metadata"
        aria-label={"The edit of " + p.name}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime * 1000)}
      />
      {/* Drawn as one picture: a three hour talk has over a thousand cuts. */}
      <div
        className="cuts"
        style={{ backgroundImage: strip(p.shots, p.durationMs) }}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const ms = ((e.clientX - box.left) / box.width) * p.durationMs;
          go(p.shots.findLastIndex((s) => s.startMs <= ms));
        }}
        aria-hidden="true"
      >
        <span style={{ left: (at / p.durationMs) * 100 + "%" }} />
      </div>
      <div className="cut-row">
        <Button size="sm" aria-disabled={now === 0} onClick={() => go(now - 1)}>
          Previous cut
        </Button>
        <Button size="sm" aria-disabled={now === p.shots.length - 1} onClick={() => go(now + 1)}>
          Next cut
        </Button>
        <span>
          Cut <span className="figure">{now + 1}</span> of{" "}
          <span className="figure">{p.shots.length}</span>, showing{" "}
          {seatName(p.shots[now]?.view ?? "wide").toLowerCase()}
        </span>
      </div>
      <ul className="talk" role="list" aria-label="Share of the talking">
        {shares(p.talkMs).map((share, seat) => (
          <li key={seat} data-view={seat}>
            {seatName(seat)} talks <b className="figure">{share}%</b>
          </li>
        ))}
        <li data-view="wide">Both on screen</li>
      </ul>
    </div>
  );
}
