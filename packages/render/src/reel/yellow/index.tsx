import type { EditPlan } from "@studio/core";
import { captionStateAtMs, type ActiveCaption, avoidFaceBox } from "../caption-layer";
import { fitSingleLine, measureReelText, reelFontCss } from "../fonts";
import { cameraAtMs, faceRectPx, framingAtFrame, type PixelRect } from "../footage";
import { FootageLayer } from "../footage-layer";
import { activeCutawayAtMs, type LookRenderProps } from "../minimal";
import { clamp, swap } from "./motion";
import { olive, YellowPage } from "./page";

function Leak({ plan, ms, punch }: { plan: EditPlan; ms: number; punch: number | undefined }) {
  const cuts: number[] = plan.cutaways.flatMap((c) => [c.startMs, c.endMs]);
  if (punch !== undefined) cuts.push(punch);
  let last = -Infinity;
  for (const t of cuts.sort((a, b) => a - b)) {
    if (t < 150 || t > plan.cut.cutDurationMs - 250 || t - last < 400) continue;
    last = t;
    const d = ms - t;
    if (d < -100 || d >= 180) continue;
    const strength = d < 0 ? (1 + d / 100) ** 3 : (1 - d / 180) ** 3;
    return (
      <div
        data-yellow-leak
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          mixBlendMode: "screen",
          background:
            "radial-gradient(90% 60% at 34% 56%,rgba(255,238,120,.95) 0%,rgba(255,150,40,.86) 46%,rgba(255,90,20,0) 100%)",
          opacity: 0.92 * strength,
          transform: `translateX(${Math.sign(d) * 200 * (1 - strength)}px)`,
        }}
      />
    );
  }
  return null;
}

function chestTop(face: PixelRect | null) {
  return Math.max(1350, face ? face.y + face.h + 28 : 0);
}

function Giant({
  text,
  age,
  punch,
  face,
}: {
  text: string;
  age: number;
  punch: boolean;
  face: PixelRect | null;
}) {
  if (age < 0) return null;
  const top = chestTop(face);
  const ceiling = Math.max(
    28,
    Math.floor(Math.min(punch ? 330 : 280, (punch ? 1860 : 1760) - top)),
  );
  const size = fitSingleLine(text, "hand", 800, 980, ceiling, 28, -0.05);
  return (
    <div
      data-yellow-giant
      style={{
        position: "absolute",
        left: 0,
        top,
        width: 1080,
        textAlign: "center",
        lineHeight: 1,
        fontSize: size,
        letterSpacing: "-.05em",
        textShadow: "0 6px 40px rgba(0,0,0,.35)",
        ...swap(age),
      }}
    >
      {text}
    </div>
  );
}

function Caption({
  plan,
  active,
  page,
  ms,
  face,
  final,
}: {
  plan: EditPlan;
  active: ActiveCaption;
  page: boolean;
  ms: number;
  face: PixelRect | null;
  final: boolean;
}) {
  const focus =
    active.group.keyWords[0] ??
    plan.beats.find(
      (b) => b.words.first <= active.group.words.first && b.words.last >= active.group.words.first,
    )?.emphasis;
  const key = page
    ? -1
    : active.words.findIndex(
        (w) => w.index === focus && w.word.cutStartMs - active.group.startMs < 1600,
      );
  const emphasis = active.words[key];
  function line(entries: ActiveCaption["words"], side = false) {
    if (!entries.length) return null;
    const text = entries.map((e) => e.word.roman).join(" ");
    const fontSize = fitSingleLine(
      text,
      "hand",
      800,
      page ? 640 : side ? 600 : 760,
      side ? 54 : 50,
      28,
      -0.02,
    );
    const width = page
      ? 660
      : side
        ? Math.ceil(measureReelText(text, "hand", 800, fontSize, -0.02)) + 4
        : 840;
    // In a tight close-up, reserve separate bands for the lead, giant and tail.
    const lowTop = emphasis ? Math.max(1652, Math.min(1760, chestTop(face) + 280) + 16) : 1652;
    const box = avoidFaceBox(
      { x: 120, y: page ? 1170 : side ? 520 : lowTop, w: width, h: fontSize * 1.2 },
      page ? null : face,
      120,
      side ? 1200 : 1860,
    );
    const fade =
      emphasis && !side && !final ? clamp((ms - entries[0]!.word.cutStartMs + 50) / 100) : 1;
    if (!fade) return null;
    return (
      <div
        data-yellow-caption={page ? "under" : side ? "side" : "low"}
        style={{
          position: "absolute",
          left: box.x,
          top: box.y,
          width,
          textAlign: side ? "left" : "center",
          color: page ? olive : undefined,
          fontSize,
          letterSpacing: "-.02em",
          opacity: fade,
          textShadow: page
            ? "none"
            : side
              ? "0 3px 18px rgba(0,0,0,.6)"
              : "0 3px 16px rgba(0,0,0,.8)",
        }}
      >
        {entries.map(({ word, index }, i) => {
          const lit =
            final || active.heldToEnd || word.cutStartMs - active.group.startMs <= 60
              ? 1
              : 1 - (1 - clamp((ms - word.cutStartMs + 20) / 90)) ** 3;
          return (
            <span key={index} data-reel-word={index} style={{ opacity: 0.3 + 0.7 * lit }}>
              {i ? " " : ""}
              {word.roman}
            </span>
          );
        })}
      </div>
    );
  }
  return (
    <div data-reel-caption-group={active.groupIndex}>
      {emphasis ? (
        <>
          {line(active.words.slice(0, key), true)}
          <Giant
            text={emphasis.word.roman}
            age={final ? 140 : ms - emphasis.word.cutStartMs + 30}
            face={face}
            punch={false}
          />
          {line(active.words.slice(key + 1))}
        </>
      ) : (
        line(active.words)
      )}
    </div>
  );
}

// The closing treatment uses the spoken tail of the final beat, clear of planned pages.
function closingWords(plan: EditPlan) {
  const beat = plan.beats.at(-1)!;
  const lastPage = plan.cutaways.at(-1);
  const words = plan.transcript.words.slice(
    Math.max(beat.words.first, beat.words.last - 5),
    beat.words.last + 1,
  );
  const lastWordMs = words.at(-1)!.cutStartMs;
  return words.filter(
    (w) => lastWordMs - w.cutStartMs <= 3600 && (!lastPage || w.cutStartMs >= lastPage.endMs + 100),
  );
}

/** Draws the yellow look from a validated plan at one output frame. */
export function YellowReel(props: LookRenderProps) {
  const { plan, aspect, frame, fps, width, height } = props;
  const { cutMs: ms, key } = framingAtFrame(plan, aspect, frame, fps);
  const duration = plan.cut.cutDurationMs;
  const final = frame >= Math.round((duration * fps) / 1000) - 1;
  const originX = key.face ? ((key.face.left + key.face.right) / 2) * width : width / 2;
  const face = faceRectPx(key, width, height, cameraAtMs(plan.camera, ms).scale, originX, 800);
  const cut = activeCutawayAtMs(plan.cutaways, ms);
  const caption = captionStateAtMs(plan.captions, plan.transcript.words, ms, duration, final);
  const closing = closingWords(plan);
  const punch = closing.length >= 2 ? closing[0]!.cutStartMs - 50 : undefined;
  const spoken =
    punch === undefined ? undefined : closing.findLast((w) => final || w.cutStartMs <= ms + 30);
  return (
    <div
      data-reel-look="yellow"
      data-reel-cut-ms={ms}
      style={{
        position: "relative",
        width,
        height,
        overflow: "hidden",
        color: "#e8ff2a",
        ...reelFontCss("hand", 800),
      }}
    >
      {cut ? (
        <YellowPage
          plan={plan}
          beat={plan.beats.find((b) => b.id === cut.beat)!}
          cut={cut}
          ms={ms}
        />
      ) : (
        <>
          <FootageLayer {...props} originX={originX} originY={800} />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(180deg,rgba(0,0,0,0) 56%,rgba(0,0,0,.36) 100%)",
            }}
          />
        </>
      )}
      {spoken && !cut ? (
        <Giant
          text={spoken.roman}
          age={final ? 140 : ms - spoken.cutStartMs + 30}
          punch
          face={face}
        />
      ) : caption ? (
        <Caption plan={plan} active={caption} page={!!cut} ms={ms} final={final} face={face} />
      ) : null}
      <Leak plan={plan} ms={ms} punch={punch} />
    </div>
  );
}
