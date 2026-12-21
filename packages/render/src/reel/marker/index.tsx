import type { EditPlan } from "@studio/core";
import { avoidFaceBox, captionStateAtMs } from "../caption-layer";
import { fitBlock, reelFontCss } from "../fonts";
import { cameraAtMs, faceRectPx, framingAtFrame, type PixelRect } from "../footage";
import { FootageLayer } from "../footage-layer";
import { ReelIcon } from "../icon";
import type { LookRenderProps } from "../minimal";
import { cardAt, clamp, easeOut, isLastFrame } from "../motion";
import { Notebook, NOTEBOOK_TOP } from "./notebook";
import { boil, linePen, loopPen, penPath, Stroke, underlinePen } from "./strokes";

const chalk = "#fffdf4";
const yellow = "#ffe14a";
const DOODLE = 190;
const DOODLE_HOLD_MS = 1500;

/** The box a doodle may use beside the head, on whichever side has more room, or null. */
export function doodleBox(face: PixelRect | null, width: number): PixelRect | null {
  if (!face) return { x: 90, y: 330, w: DOODLE, h: DOODLE };
  const left = face.x - 28;
  const right = width - 60 - (face.x + face.w + 28);
  const y = Math.max(260, face.y - 60);
  if (Math.max(left - 60, right) < DOODLE) {
    // A close-up leaves no side room. Above the head is the only clear place left.
    return face.y - 28 - DOODLE >= 236
      ? { x: 90, y: Math.max(236, face.y - 40 - DOODLE), w: DOODLE, h: DOODLE }
      : null;
  }
  return left - 60 >= right
    ? { x: left - DOODLE, y, w: DOODLE, h: DOODLE }
    : { x: face.x + face.w + 28, y, w: DOODLE, h: DOODLE };
}

/** Draws the icon of a thing at the moment it is named, with a short pen arrow. */
function Doodle({ plan, ms, face }: { plan: EditPlan; ms: number; face: PixelRect | null }) {
  const words = plan.transcript.words;
  const concept = plan.beats
    .flatMap((b) => b.concepts)
    .sort((a, b) => a.word - b.word)
    .findLast((c) => words[c.word]!.cutStartMs <= ms);
  if (!concept) return null;
  const age = ms - words[concept.word]!.cutStartMs;
  const box = doodleBox(face, 1080);
  if (!box || age > DOODLE_HOLD_MS) return null;
  const seed = boil(ms);
  return (
    <div
      data-marker-doodle={concept.icon}
      style={{
        position: "absolute",
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        opacity: 1 - clamp((age - DOODLE_HOLD_MS + 160) / 160),
        transform: `rotate(${-5 + seed}deg)`,
        filter: "drop-shadow(0 4px 10px rgba(0,0,0,.55))",
      }}
    >
      <Stroke
        pens={[loopPen(seed)]}
        progress={easeOut(age / 320)}
        color={yellow}
        width={9}
        style={{ inset: 0, width: "100%", height: "100%" }}
      />
      <div style={{ position: "absolute", left: 40, top: 40 }}>
        <ReelIcon
          name={concept.icon}
          size={110}
          color={chalk}
          strokeWidth={2.4}
          drawProgress={(age - 120) / 380}
        />
      </div>
    </div>
  );
}

function Caption({
  plan,
  ms,
  final,
  face,
  onPaper,
}: {
  plan: EditPlan;
  ms: number;
  final: boolean;
  face: PixelRect | null;
  onPaper: boolean;
}) {
  const active = captionStateAtMs(
    plan.captions,
    plan.transcript.words,
    ms,
    plan.cut.cutDurationMs,
    final,
  );
  if (!active) return null;
  const { lines, size } = fitBlock(active.words.map((w) => w.word.roman).join(" "), "hand", 800, {
    width: 800,
    maxLines: 2,
    maxSize: onPaper ? 68 : 88,
    minSize: 56,
  });
  const leading = Math.round(size * 1.32);
  const h = lines.length * leading;
  const box = avoidFaceBox(
    { x: 72, y: onPaper ? 1610 - h : Math.min(1370, 1560 - h), w: 860, h },
    onPaper ? null : face,
    260,
    1700,
  );
  let cursor = 0;
  return (
    <div
      data-reel-caption-group={active.groupIndex}
      data-reel-caption-box={[box.x, box.y, box.w, box.h].map(Math.round).join(",")}
      style={{
        position: "absolute",
        left: box.x,
        top: box.y,
        width: box.w,
        textAlign: "center",
        ...reelFontCss("hand", 800),
        fontSize: size,
        lineHeight: `${leading}px`,
        whiteSpace: "pre",
        color: onPaper ? "#1d2440" : chalk,
        textShadow: onPaper ? undefined : "0 3px 16px rgba(0,0,0,.85),0 0 3px rgba(0,0,0,.9)",
        opacity: active.groupIndex && !final ? active.groupAlpha : 1,
      }}
    >
      {lines.map((line, i) => {
        const entries = active.words.slice(cursor, (cursor += line.split(" ").length));
        return (
          <div key={i}>
            {entries.map(({ word, index, isKey, lit }, j) => {
              const drawn = final ? 1 : easeOut((ms - word.cutStartMs) / 300);
              return (
                <span key={index}>
                  {j ? " " : ""}
                  <span
                    data-reel-word={index}
                    style={{
                      position: "relative",
                      display: "inline-block",
                      // Room for the pen loop, inside the 60 pixels the measured line leaves free.
                      margin: isKey && index % 2 ? "0 .16em" : undefined,
                      // The hook reads in full on the cover frame, with no sound needed.
                      opacity: active.groupIndex ? 0.35 + 0.65 * lit : 1,
                      color: isKey && !onPaper ? yellow : undefined,
                    }}
                  >
                    {word.roman}
                    {isKey && (
                      <span data-marker-stroke={index % 2 ? "loop" : "underline"}>
                        <Stroke
                          pens={[
                            index % 2 ? loopPen(boil(ms) + index) : underlinePen(boil(ms) + index),
                          ]}
                          progress={drawn}
                          color={onPaper ? "#e0312f" : yellow}
                          width={9}
                          style={
                            index % 2
                              ? { left: "-10%", top: "-4%", width: "120%", height: "112%" }
                              : { left: 0, top: "84%", width: "100%", height: "26%" }
                          }
                        />
                      </span>
                    )}
                  </span>
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/** A pen frame round the whole picture, redrawn like a flip book. */
function Frame({ ms }: { ms: number }) {
  const s = boil(ms) * 40;
  const inset = 34;
  const [r, b] = [1080 - inset, 1920 - inset];
  return (
    <svg
      width={1080}
      height={1920}
      data-marker-frame={boil(ms)}
      style={{ position: "absolute", inset: 0, filter: "drop-shadow(0 2px 5px rgba(0,0,0,.4))" }}
    >
      {[
        linePen(inset - 12, inset, r + 10, inset + 6, s),
        linePen(r, inset - 10, r - 5, b + 12, s + 1),
        linePen(r + 12, b, inset - 8, b - 4, s + 2),
        linePen(inset, b + 10, inset + 5, inset - 14, s + 3),
      ].map((pen, i) => (
        <path
          key={i}
          d={penPath(pen)}
          fill="none"
          stroke={chalk}
          strokeWidth={8}
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}

/**
 * Pen on video: the raw footage stays untouched while loops, underlines and
 * doodles are drawn over it as the words land. Cards are a notebook page that
 * slides up under the speaker's face.
 */
export function MarkerReel(props: LookRenderProps) {
  const { plan, aspect, frame, fps, width, height } = props;
  const { cutMs: ms, key } = framingAtFrame(plan, aspect, frame, fps);
  const final = isLastFrame(plan, frame, fps);
  const face = faceRectPx(key, width, height, cameraAtMs(plan.camera, ms).scale);
  const card = cardAt(plan, ms);
  return (
    <div
      data-reel-look="marker"
      data-reel-cut-ms={ms}
      style={{ position: "relative", width, height, overflow: "hidden", background: "#111" }}
    >
      {card ? (
        // The page covers the lower half, so the speaker is reframed into the space above it.
        <FootageLayer {...props} height={NOTEBOOK_TOP + 60} />
      ) : (
        <FootageLayer {...props} />
      )}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "linear-gradient(180deg,rgba(0,0,0,0) 55%,rgba(0,0,0,.42) 100%)",
        }}
      />
      {!card && <Doodle plan={plan} ms={ms} face={face} />}
      {card && <Notebook {...card} />}
      <Caption {...{ plan, ms, final, face }} onPaper={card !== null} />
      <Frame ms={ms} />
    </div>
  );
}
