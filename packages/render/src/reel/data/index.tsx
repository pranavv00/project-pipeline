import { captionGroupAtMs } from "../caption-layer";
import { CutawayView } from "../cutaways";
import { fitSingleLine, reelFontCss } from "../fonts";
import { framingAtFrame } from "../footage";
import { FootageLayer } from "../footage-layer";
import { activeCutawayAtMs, type LookRenderProps } from "../minimal";
import { TextPanel } from "./panel";
import { Chips, statWindows, Stat } from "./stat";
import { bg, lime, out, position, progress, white, type Panel } from "./style";

function Captions({
  plan,
  ms,
  final,
}: {
  plan: LookRenderProps["plan"];
  ms: number;
  final: boolean;
}) {
  const duration = plan.cut.cutDurationMs;
  const active = captionGroupAtMs(plan.captions, final ? duration : ms, duration);
  if (!active) return null;
  const { group, groupIndex, heldToEnd } = active;
  const words = plan.transcript.words.slice(group.words.first, group.words.last + 1);
  const text = words.map((w) => w.roman).join(" ");
  const t = final || !groupIndex ? 1 : out(ms - group.startMs, 120, 4);
  return (
    <div
      data-reel-caption-group={groupIndex}
      data-reel-caption-held={heldToEnd || final}
      data-reel-caption-mode={plan.captions.mode}
      style={{
        ...position(120, 1512),
        ...reelFontCss("lead", 700),
        width: 840,
        textAlign: "center",
        fontSize: fitSingleLine(text, "lead", 700, 800, 58, 36, -0.015),
        lineHeight: 1.2,
        letterSpacing: "-.015em",
        color: "#fff",
        whiteSpace: "pre",
        opacity: t,
        transform: `translateY(${12 * (1 - t)}px)`,
      }}
    >
      {words.map((word, i) => {
        const index = group.words.first + i;
        const lit =
          final || heldToEnd || word.cutStartMs <= 120 ? 1 : out(ms - word.cutStartMs + 20, 90);
        return (
          <span
            key={index}
            data-reel-word={index}
            data-reel-word-lit={lit.toFixed(2)}
            style={{
              display: "inline-block",
              margin: "0 2px",
              opacity: 0.28 + 0.72 * lit,
              color: group.keyWords.includes(index) ? lime : undefined,
            }}
          >
            {i ? " " : ""}
            {word.roman}
          </span>
        );
      })}
    </div>
  );
}

/** Graph-paper data story. All motion is frame driven (https://www.remotion.dev/docs/animating-properties). */
export function DataReel(props: LookRenderProps) {
  const { plan, aspect, frame, fps, width, height } = props;
  const { cutMs: ms, key } = framingAtFrame(plan, aspect, frame, fps);
  const { words } = plan.transcript;
  const duration = plan.cut.cutDurationMs;
  const final = frame >= Math.round((duration * fps) / 1000) - 1;
  const active = activeCutawayAtMs(plan.cutaways, ms);
  const starts = plan.beats.map((b, i) => (i ? words[b.words.first]!.cutStartMs : 0));
  const index = starts.findLastIndex((t) => t <= ms);
  const beat = plan.beats[index]!;
  const card = active?.beat === beat.id ? active : null;
  const start = starts[index]!,
    end = starts[index + 1] ?? duration;
  const variant = card?.variant ?? plan.cutaways.find((c) => c.beat === beat.id)?.variant ?? 0;
  const panel: Panel = {
    plan,
    beat,
    start,
    end,
    ms,
    accent: (index + variant) % 2 === 0,
  };
  const stats = statWindows(plan, starts);
  const current = stats.find((s) => s.start <= ms && ms < s.end);
  const finished = stats.filter((s) => s.end <= ms && s.end < duration - 300);
  const headline = stats.reduce<(typeof stats)[number] | undefined>((best, s) => {
    const rank = (row: typeof s) =>
      row.n.unit === "%" || row.n.unit === "percent" ? 0 : row.n.value;
    return !best || rank(s) > rank(best) ? s : best;
  }, undefined);
  // The headline pulses the whole card. Framing and in-card camera moves stay in FootageLayer.
  const age = headline ? ms - headline.hit : -1;
  const scale = 1 + 0.06 * out(age, 140, 5) - 0.04 * out(age - 160, 600);
  const exit = end === duration ? 0 : progress(ms - end + 190, 180) ** 3;
  const center = key.face ? (key.face.left + key.face.right) / 2 : 0.5;
  // The recipe crops 220 px from the top. For a close-up, use the full inner
  // card width and reserve room below the detected face for the moving mouth.
  const close = key.face && key.face.bottom * 1244 > 820;
  const videoWidth = close ? 630 : 700;
  const videoHeight = close ? 1120 : 1244;
  const left = Math.max(630 - videoWidth, Math.min(0, Math.trunc(320 - center * videoWidth)));
  const top = close
    ? Math.min(videoHeight - 600, Math.round(key.face!.bottom * videoHeight - 528))
    : 220;
  // Keep the grid moving gently even during a long held caption over still footage.
  const offset = (ms * 0.008) % 60;
  return (
    <div
      data-reel-look="data"
      data-reel-cut-ms={ms}
      style={{
        position: "relative",
        width,
        height,
        overflow: "hidden",
        backgroundColor: bg,
        color: white,
        backgroundImage:
          "radial-gradient(450px 450px at 540px 560px,rgba(184,255,70,.15),rgba(184,255,70,0)),linear-gradient(rgba(255,255,255,.055) 2px,transparent 2px),linear-gradient(90deg,rgba(255,255,255,.055) 2px,transparent 2px)",
        backgroundSize: "1080px 1920px,60px 60px,60px 60px",
        backgroundRepeat: "no-repeat,repeat,repeat",
        backgroundPosition: `0 0,0 ${30 + offset}px,${offset}px 30px`,
      }}
    >
      <div
        data-reel-beat={beat.id}
        data-cutaway={card?.graphic}
        data-cutaway-variant={card?.variant}
        style={{
          ...position(0, 0),
          width,
          height: 860,
          opacity: 1 - exit,
          transform: `translateY(${-30 * exit}px)`,
        }}
      >
        {card?.graphic === "flow" ? (
          <div
            style={{
              ...position(237, 410),
              width: 1080,
              height: 750,
              overflow: "hidden",
              transformOrigin: "top left",
              transform: "scale(.56)",
            }}
          >
            <div style={{ ...position(0, -360), width, height }}>
              <CutawayView {...props} cutaway={card} words={words} beat={beat} cutMs={ms} />
            </div>
          </div>
        ) : current && ms >= current.hit - 780 ? (
          <Stat
            {...panel}
            {...current}
            previous={finished.map((s) => s.n)}
            headline={headline === current}
          />
        ) : (
          <TextPanel {...panel} />
        )}
      </div>
      <Chips plan={plan} ms={ms} finished={finished} />
      <div
        style={{
          ...position(220, 870),
          transformOrigin: "50% 40%",
          transform: `scale(${scale})`,
          width: 640,
          height: 610,
          boxSizing: "border-box",
          borderRadius: 44,
          overflow: "hidden",
          background: "#1b1a18",
          border: "5px solid rgba(255,255,255,.9)",
          boxShadow: "0 30px 80px rgba(0,0,0,.6)",
        }}
      >
        <div style={position(left, -top)}>
          <FootageLayer {...props} width={videoWidth} height={videoHeight} />
        </div>
      </div>
      <Captions plan={plan} ms={ms} final={final} />
    </div>
  );
}
