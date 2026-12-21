import { captionStateAtMs } from "../caption-layer";
import { framingAtFrame } from "../footage";
import { FootageLayer } from "../footage-layer";
import { fitSingleLine, reelFontCss } from "../fonts";
import { activeCutawayAtMs, type LookRenderProps } from "../minimal";
import { Diagram } from "./diagram";
import { box, ink, marker, paper, progress, type Panel } from "./motion";

function Caption({ plan, ms, final }: Panel) {
  const active = captionStateAtMs(
    plan.captions,
    plan.transcript.words,
    ms,
    plan.cut.cutDurationMs,
    final,
  );
  if (!active) return null;
  const { groupIndex, group, words, heldToEnd } = active;
  const done = final || heldToEnd;
  const alpha = !groupIndex || done ? 1 : progress(ms - group.startMs, 120, 4);
  const size = fitSingleLine(
    words.map((w) => w.word.roman).join(" "),
    "lead",
    700,
    740 - words.length * 4 - group.keyWords.length * 14,
    58,
    36,
    -0.015,
  );
  return (
    <div
      data-reel-caption-group={groupIndex}
      data-reel-caption-held={done}
      data-reel-caption-mode={plan.captions.mode}
      style={{
        ...box(120, 726, 768),
        ...reelFontCss("lead", 700),
        textAlign: "center",
        whiteSpace: "nowrap",
        fontSize: size,
        lineHeight: 1.2,
        letterSpacing: "-0.015em",
        opacity: alpha,
        transform: "translateY(" + (1 - alpha) * 10 + "px)",
      }}
    >
      {words.map(({ word, index, isKey }, i) => {
        const elapsed = ms - word.cutStartMs;
        const lit = done || word.cutStartMs <= 120 ? 1 : progress(elapsed + 20, 90, 3);
        return (
          <span key={index}>
            {i ? " " : null}
            <span
              data-reel-word={index}
              data-reel-word-lit={lit.toFixed(2)}
              data-reel-word-key={isKey}
              style={{
                display: "inline-block",
                margin: "0 2px",
                opacity: 0.26 + 0.74 * lit,
                ...(isKey ? marker(done ? 1 : progress(elapsed, 220, 4), true) : {}),
              }}
            >
              {word.roman}
            </span>
          </span>
        );
      })}
    </div>
  );
}

/**
 * Cream teaching panel and continuous speaker window from kinoedits explainer.py.
 * Inter Tight 800 → Inter 800, Figtree 600/700 → Poppins 600/700,
 * and Geist Mono 500 → JetBrains Mono 500.
 */
export function ExplainerReel(props: LookRenderProps) {
  const { plan, frame, fps, width, height, aspect } = props;
  const { key, cutMs: ms } = framingAtFrame(plan, aspect, frame, fps);
  const duration = plan.cut.cutDurationMs;
  const final = frame >= Math.round((duration * fps) / 1000) - 1;
  const card = activeCutawayAtMs(plan.cutaways, ms);
  const onset = (i: number) => plan.transcript.words[plan.beats[i]!.words.first]!.cutStartMs;
  const i = card
    ? plan.beats.findIndex((b) => b.id === card.beat)
    : Math.max(
        0,
        plan.beats.findLastIndex((_, j) => onset(j) <= ms),
      );
  const start = i ? onset(i) : 0;
  const end = Math.max(card?.endMs ?? 0, i + 1 < plan.beats.length ? onset(i + 1) : duration);
  // A card may cover only part of its sentence. Keep its layout through the hold.
  const variant =
    (card?.variant ?? plan.cutaways.find((c) => c.beat === plan.beats[i]!.id)?.variant ?? 0) % 2;
  const panel = { plan, beat: plan.beats[i]!, card, variant, start, end, ms, final };
  const exit =
    final || end === duration ? 0 : progress(ms - end + Math.min(150, (end - start) / 3), 140) ** 3;
  // Continue the diagram rise gently between spoken cues, including long held figures.
  const drift = 10 * Math.cos(((ms - start) * Math.PI) / 1200);
  const originX = key.face ? (width * (key.face.left + key.face.right)) / 2 : width / 2;
  return (
    <div
      data-reel-look="explainer"
      data-reel-cut-ms={ms}
      style={{
        position: "relative",
        width,
        height,
        overflow: "hidden",
        color: ink,
        background: paper,
      }}
    >
      <div style={box(0, 430, width, height)}>
        <FootageLayer {...props} originX={originX} originY={720} />
      </div>
      <div style={{ ...box(0, 0, width, 860), background: paper }}>
        <div style={{ ...box(0, 856, width, 4), background: ink, opacity: 0.9 }} />
        <div
          style={{
            ...box(120, 236, 840, 8),
            background: "rgba(20,20,20,.1)",
            borderRadius: 4,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              background: ink,
              transformOrigin: "left",
              transform: "scaleX(" + (final ? 1 : ms / duration) + ")",
            }}
          />
        </div>
        <div
          data-reel-beat={panel.beat.id}
          style={{
            ...box(0, 0, width, 860),
            opacity: 1 - exit,
            transform: "translateY(" + drift + "px)",
            filter: exit ? "blur(" + exit * 10 + "px)" : undefined,
          }}
        >
          <Diagram {...panel} />
        </div>
        <Caption {...panel} />
      </div>
    </div>
  );
}
