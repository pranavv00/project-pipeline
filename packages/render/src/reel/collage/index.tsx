import { captionStateAtMs } from "../caption-layer";
import { fitSingleLine } from "../fonts";
import { cameraAtMs, faceRectPx, framingAtFrame } from "../footage";
import { FootageLayer } from "../footage-layer";
import { activeCutawayAtMs, type LookRenderProps } from "../minimal";
import { absolute, back, navy, cream, progress, strip, Tape } from "./paper";
import { pages } from "./pages";
import { Sheet } from "./sheet";

const grain = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" seed="7" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .45 0 0 0 0 .38 0 0 0 0 .28 0 0 0 .55 0"/></filter><rect width="360" height="360" filter="url(#n)"/></svg>`,
);

function Caption({
  plan,
  now,
  final,
  top,
}: {
  top: number;
  plan: LookRenderProps["plan"];
  now: number;
  final: boolean;
}) {
  const duration = plan.cut.cutDurationMs;
  const active = captionStateAtMs(plan.captions, plan.transcript.words, now, duration, final);
  if (!active) return null;
  const { words, group, groupIndex } = active;
  const text = words.map((w) => w.word.roman).join(" ");
  const size = fitSingleLine(text, "serifItalic", 400, 600, 62, 38);
  const t = final || !groupIndex ? 1 : back(progress(now - group.startMs, 140), 2);
  const out =
    groupIndex === plan.captions.groups.length - 1 ? 1 : 1 - progress(now - group.endMs + 60, 60);
  return (
    <div
      data-reel-caption-group={groupIndex}
      data-reel-caption-held={active.heldToEnd || final}
      data-reel-font-size={size}
      style={{
        ...absolute,
        left: 120,
        top,
        width: 660,
        textAlign: "center",
        opacity: t * out,
        transform: `translateY(${18 * (1 - t)}px)`,
      }}
    >
      <div
        style={{
          ...strip,
          position: "relative",
          display: "inline-block",
          padding: "8px 26px 13px",
          boxShadow: "3px 5px 0 #3c2c144d",
          fontSize: size,
          transformOrigin: "center",
          transform: `rotate(${groupIndex % 2 ? 1.2 : -1.2}deg)`,
        }}
      >
        {words.map(({ word, index, isKey }, i) => {
          const lit =
            final || word.cutStartMs - group.startMs <= 50
              ? 1
              : 1 - (1 - progress(now - word.cutStartMs + 20, 90)) ** 3;
          return (
            <span
              key={index}
              data-reel-word={index}
              data-reel-word-lit={lit.toFixed(2)}
              style={{
                opacity: 0.25 + 0.75 * lit,
                ...(isKey ? { color: navy, fontStyle: "italic" } : {}),
              }}
            >
              {i ? " " : ""}
              {word.roman}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Paper collage, following collage.py's plain-footage branch on the 1080 x 1920 canvas. */
export function CollageReel(props: LookRenderProps) {
  const { plan, frame, fps, width, height, aspect } = props;
  const { key, cutMs } = framingAtFrame(plan, aspect, frame, fps);
  const duration = plan.cut.cutDurationMs;
  const final = frame >= Math.round((duration * fps) / 1000) - 1;
  const words = plan.transcript.words;
  const face = faceRectPx(key, 740, 1316, cameraAtMs(plan.camera, cutMs).scale);
  // Keep eyes and mouth above the strip even for a low subject.
  const offset = face ? Math.max(0, Math.min(576, face.y + face.h - 540)) : 360;
  // For a close-up or an uncertain face box, put the strip on the bottom border.
  const captionTop = !face || face.y + face.h - offset > 550 ? 1750 : 1640;
  const sheets = pages(plan);
  const starts = sheets.map((b, i) =>
    i ? Math.max(0, words[b.words.first]!.cutStartMs - 100) : 0,
  );
  const activeCard = activeCutawayAtMs(plan.cutaways, cutMs);
  const foreground = starts.findLastIndex((start) => start <= cutMs);
  // Keep the paper moving relative to the taped photo, even on a quiet final sheet.
  const drift = (cutMs * 2 * Math.PI) / 2200;
  const stageX = 20 * Math.sin(drift);
  const stageY = -22 * Math.cos(drift);
  return (
    <div
      data-reel-look="collage"
      data-reel-cut-ms={cutMs}
      style={{
        position: "relative",
        width,
        height,
        overflow: "hidden",
        background: "radial-gradient(120% 90% at 50% 40%,#efe9dc,#e9e2d3 55%,#dcd3c0)",
      }}
    >
      {/* Shared cards normally occupy the full canvas. Let the sheet show through
          and wrap long labels inside the narrow torn cards. */}
      <style>{`
        [data-collage-cards] > [data-cutaway] { background: transparent !important }
        [data-collage-cards="torn"] > [data-cutaway] > div > div:last-child {
          white-space: normal !important;
          overflow-wrap: anywhere;
          text-wrap: balance;
        }
      `}</style>
      <div
        style={{
          ...absolute,
          inset: 0,
          transformOrigin: "50% 30%",
          transform: `scale(${1 + (0.035 * cutMs) / duration}) translate(${stageX}px, ${stageY}px)`,
        }}
      >
        <div
          style={{
            ...absolute,
            left: 70,
            top: 236,
            width: 940,
            height: 760,
            background: "rgba(60,44,20,.22)",
            borderRadius: 8,
            filter: "blur(18px)",
          }}
        />
        {sheets.map((beat, index) => {
          const start = starts[index]!,
            end = starts[index + 1] ?? duration;
          if (cutMs < start || cutMs >= end + 450) return null;
          // Keep the same sticker colour and side through the slide and hold.
          const cards = plan.cutaways.filter((c) => c.beat === beat.id);
          const card = cards.find((c) => cutMs < c.endMs) ?? cards.at(-1);
          const front = index === foreground;
          const contentBeat =
            front && activeCard ? (plan.beats.find((b) => b.id === activeCard.beat) ?? beat) : beat;
          return (
            <Sheet
              key={index}
              {...{ beat: contentBeat, words, start, end, index }}
              card={front ? (activeCard ?? card) : card}
              showCard={front && activeCard !== null}
              now={cutMs}
              final={final && front}
            />
          );
        })}
      </div>
      <div
        style={{
          ...absolute,
          left: 150,
          top: 1040,
          width: 780,
          height: 780,
          background: cream,
          boxShadow: "6px 12px 0 rgba(60,44,20,.22)",
        }}
      >
        <div style={{ ...absolute, inset: 20, overflow: "hidden" }}>
          <div style={{ ...absolute, top: -offset }}>
            <FootageLayer {...props} width={740} height={1316} />
          </div>
        </div>
      </div>
      <Tape left={96} top={1024} angle={-34} />
      <Tape left={832} top={1024} angle={32} />
      <Caption top={captionTop} plan={plan} now={cutMs} final={final} />
      <div
        style={{
          ...absolute,
          inset: 0,
          mixBlendMode: "multiply",
          opacity: 0.22,
          backgroundImage: `url("data:image/svg+xml,${grain}")`,
        }}
      />
    </div>
  );
}
