import type { EditPlan } from "@studio/core";
import { avoidFaceBox, captionStateAtMs } from "../caption-layer";
import { fitBlock, fitSingleLine, reelFontCss } from "../fonts";
import { cameraAtMs, faceRectPx, framingAtFrame, type PixelRect } from "../footage";
import { FootageLayer } from "../footage-layer";
import type { LookRenderProps } from "../minimal";
import { cardAt, clamp, easeOut, isLastFrame, noise } from "../motion";
import { TapeMenu } from "./menu";

const GLITCH_MS = 220;
const osd = { ...reelFontCss("mono", 500), textTransform: "uppercase" } as const;

/** Strength of the tracking error at `ms`: full on a planned picture change, gone 220 ms later. */
export function glitchAt(plan: EditPlan, ms: number): number {
  const changes = [
    ...plan.camera.map((m) => m.atMs),
    ...plan.cutaways.flatMap((c) => [c.startMs, c.endMs]),
  ];
  const last = Math.max(-Infinity, ...changes.filter((t) => t > 0 && t <= ms));
  const age = ms - last;
  return age < GLITCH_MS ? (1 - age / GLITCH_MS) ** 1.5 : 0;
}

/** Colour ghosts and torn scan bands, drawn only on the few frames after a change. */
function TrackingError(props: LookRenderProps & { strength: number }) {
  const { frame, width, height, strength } = props;
  const bands = [0, 1, 2, 3].map((i) => {
    const top = 6 + 22 * i + 14 * noise(frame, i);
    return { top, bottom: 100 - top - 4 - 9 * noise(frame, i + 9), dx: noise(frame, i + 20) - 0.5 };
  });
  return (
    <div data-tape-glitch={strength.toFixed(2)} style={{ position: "absolute", inset: 0 }}>
      {(["#ff0040", "#00e5ff"] as const).map((tint, i) => (
        <div
          key={tint}
          style={{
            position: "absolute",
            inset: 0,
            mixBlendMode: "screen",
            opacity: 0.75 * strength,
            transform: `translateX(${(i ? 34 : -34) * strength}px)`,
          }}
        >
          <div style={{ position: "absolute", inset: 0, isolation: "isolate" }}>
            <FootageLayer {...props} />
            <div
              style={{ position: "absolute", inset: 0, background: tint, mixBlendMode: "multiply" }}
            />
          </div>
        </div>
      ))}
      {bands.map((band, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width,
            height,
            clipPath: `inset(${band.top}% 0 ${band.bottom}% 0)`,
            transform: `translateX(${band.dx * 380 * strength}px)`,
          }}
        >
          <FootageLayer {...props} />
        </div>
      ))}
    </div>
  );
}

/** The tape itself: scan lines, a rolling tracking bar and a soft vignette. */
function TapeTexture({ ms, frame }: { ms: number; frame: number }) {
  const roll = 1920 - ((ms * 0.34) % 2300);
  return (
    <div data-tape-texture style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(90% 70% at 50% 46%,transparent 55%,rgba(4,6,20,.6) 100%),repeating-linear-gradient(0deg,rgba(0,0,0,.2) 0 2px,transparent 2px 6px)",
        }}
      />
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: `${-10 + 60 * noise(frame, i)}%`,
            top: roll + i * 22,
            width: `${30 + 60 * noise(frame, i + 5)}%`,
            height: 3 + 7 * noise(frame, i + 10),
            background: "rgba(255,255,255,.34)",
          }}
        />
      ))}
    </div>
  );
}

/** Recorder display. The counter is the edit's own clock, so it is never a made-up figure. */
function Display({ ms }: { ms: number }) {
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  const time = `${two(ms / 60000)}:${two((ms / 1000) % 60)}:${two(((ms % 1000) * 30) / 1000)}`;
  return (
    <div
      style={{
        ...osd,
        position: "absolute",
        left: 72,
        top: 240,
        width: 860,
        display: "flex",
        justifyContent: "space-between",
        fontSize: 40,
        color: "#fff",
        textShadow: "3px 3px 0 rgba(0,0,0,.75)",
      }}
    >
      <span>
        <span style={{ color: "#ff3b3b", opacity: Math.floor(ms / 500) % 2 ? 0.25 : 1 }}>●</span>{" "}
        REC
      </span>
      <span data-tape-counter>{time}</span>
    </div>
  );
}

function Caption({
  plan,
  ms,
  final,
  face,
  card,
}: {
  plan: EditPlan;
  ms: number;
  final: boolean;
  face: PixelRect | null;
  card: boolean;
}) {
  const active = captionStateAtMs(
    plan.captions,
    plan.transcript.words,
    ms,
    plan.cut.cutDurationMs,
    final,
  );
  if (!active) return null;
  const key = card ? undefined : active.words.find((w) => w.isKey);
  const text = (list: typeof active.words) => list.map((w) => w.word.roman).join(" ");
  const big = key?.word.roman.replace(/[.,!?;:]+$/u, "").toLocaleUpperCase("en-IN");
  const bigSize = big ? fitSingleLine(big, "condensed", 700, 800, 330, 120) : 0;
  // The big word stays in spoken order: words before it sit above, words after it below.
  const at = key ? active.words.indexOf(key) : active.words.length;
  const lines = [active.words.slice(0, at), active.words.slice(at + 1)].map((words) =>
    words.length
      ? fitBlock(text(words), "mono", 500, { width: 780, maxLines: 2, maxSize: 62, minSize: 56 })
      : { lines: [], size: 0 },
  );
  const h = lines.reduce((sum, b) => sum + b.lines.length * b.size * 1.3, bigSize * 0.86);
  const box = avoidFaceBox(
    { x: 72, y: Math.min(card ? 1410 : 1330, 1560 - h), w: 860, h },
    card ? null : face,
    320,
    1700,
  );
  const enter = active.groupIndex ? easeOut((ms - active.group.startMs) / 120) : 1;
  const ghost = 10 + 26 * (1 - easeOut((ms - (key?.word.cutStartMs ?? 0)) / 260));
  const small = (block: (typeof lines)[number]) => (
    <div data-tape-line style={{ ...osd, fontSize: block.size, lineHeight: 1.3, color: "#fff" }}>
      {block.lines.map((line, i) => (
        <div key={i}>
          <span style={{ background: "rgba(8,10,24,.78)", padding: "0 14px" }}>{line}</span>
        </div>
      ))}
    </div>
  );
  return (
    <div
      data-reel-caption-group={active.groupIndex}
      data-reel-caption-box={[box.x, box.y, box.w, box.h].map(Math.round).join(",")}
      style={{
        position: "absolute",
        left: box.x,
        top: box.y,
        width: box.w,
        whiteSpace: "pre",
        opacity: final ? 1 : enter,
      }}
    >
      {small(lines[0]!)}
      {big && (
        <div
          data-tape-key={key!.index}
          style={{
            ...reelFontCss("condensed", 700),
            fontSize: bigSize,
            // Teko's capitals fill 62% of the em, so a tight line keeps them off the words above.
            lineHeight: 0.86,
            color: "#fff",
            textShadow: `${ghost}px 0 0 rgba(255,0,64,.85),${-ghost}px 0 0 rgba(0,229,255,.85),0 8px 30px rgba(0,0,0,.6)`,
          }}
        >
          {big}
        </div>
      )}
      {small(lines[1]!)}
    </div>
  );
}

/**
 * Camcorder tape: scan lines, a real running counter and a tracking error on
 * every planned cut. Cards are the recorder's blue menu with the speaker still
 * playing in a window. Nothing here is a filter on the footage.
 */
export function TapeReel(props: LookRenderProps) {
  const { plan, aspect, frame, fps, width, height } = props;
  const { cutMs: ms, key } = framingAtFrame(plan, aspect, frame, fps);
  const final = isLastFrame(plan, frame, fps);
  const face = faceRectPx(key, width, height, cameraAtMs(plan.camera, ms).scale);
  const strength = glitchAt(plan, ms);
  const card = cardAt(plan, ms);
  return (
    <div
      data-reel-look="tape"
      data-reel-cut-ms={ms}
      style={{ position: "relative", width, height, overflow: "hidden", background: "#0a0c1e" }}
    >
      {card ? (
        <TapeMenu {...card} strength={strength}>
          <FootageLayer {...props} width={500} height={560} />
        </TapeMenu>
      ) : (
        <>
          <FootageLayer {...props} />
          <div style={{ position: "absolute", inset: 0, background: "rgba(24,40,110,.14)" }} />
          {strength > 0 && <TrackingError {...props} strength={clamp(strength)} />}
        </>
      )}
      <Caption {...{ plan, ms, final, face }} card={card !== null} />
      <TapeTexture ms={ms} frame={frame} />
      <Display ms={ms} />
    </div>
  );
}
