import { captionCase } from "@studio/core";
import type { CSSProperties, ReactNode } from "react";
import type {
  AspectRatio,
  Beat,
  Concept,
  Cutaway,
  EditPlan,
  Graphic,
  SpokenItem,
  TranscriptWord,
} from "@studio/core";
import { countUp } from "../remotion/motion";
import { fitBlock, fitSingleLine, reelFontCss } from "./fonts";
import { FootageLayer } from "./footage-layer";
import { ReelIcon } from "./icon";

/** True for light cutaway pages that need dark caption ink instead of white. */
export function cutawayUsesLightPage(graphic: Graphic): boolean {
  return graphic === "list" || graphic === "compare" || graphic === "tiles" || graphic === "flow";
}

/** Deterministic torn-paper polygon matching `minimal.py`, with no `Math.random()`. */
export function tornPolygon(seed: number): string {
  const n = (i: number, s: number) => {
    const v = Math.sin(i * 12.9898 + (seed + 1) * s) * 43758.5453;
    return (v - Math.floor(v)) * 2.4;
  };
  const N = 22;
  const pts: string[] = [];
  for (let i = 0; i <= N; i++) pts.push(`${((i * 100) / N).toFixed(1)}% ${n(i, 78.2).toFixed(2)}%`);
  for (let i = 0; i <= N; i++)
    pts.push(`${(100 - n(i, 31.7)).toFixed(2)}% ${((i * 100) / N).toFixed(1)}%`);
  for (let i = 0; i <= N; i++)
    pts.push(`${(100 - (i * 100) / N).toFixed(1)}% ${(100 - n(i, 55.1)).toFixed(2)}%`);
  for (let i = 0; i <= N; i++)
    pts.push(`${n(i, 17.3).toFixed(2)}% ${(100 - (i * 100) / N).toFixed(1)}%`);
  return `polygon(${pts.join(",")})`;
}

const stripTrailPunct = (s: string) => s.replace(/[.,!?;:]+$/u, "");

/** The single spoken word a beat highlights: `beat.emphasis`, falling back to the beat's last word. */
function beatFocusWord(beat: Beat, words: readonly TranscriptWord[]): string {
  const idx = beat.emphasis ?? beat.words.last;
  return stripTrailPunct(words[idx]?.roman ?? "");
}

/** Finds a concept icon belonging to `item`, matching strictly by transcript index span. */
function iconForItem(beat: Beat, item: SpokenItem): Concept | undefined {
  return beat.concepts.find((c) => c.word >= item.words.first && c.word <= item.words.last);
}

/**
 * Pure: returns the exact text strings drawn by a cutaway for a beat.
 * Every string comes directly from the beat or its transcript words — nothing invented.
 */
export function cutawayText(
  beat: Beat,
  words: readonly TranscriptWord[],
  graphic: Graphic,
): string[] {
  switch (graphic) {
    case "stat":
      return beat.numbers[0] ? [beat.numbers[0].display] : [];
    case "question": {
      const w = captionCase(beatFocusWord(beat, words), true);
      return w ? [`${w}?`] : [];
    }
    case "list":
    case "tiles":
    case "flow":
      return beat.items.map((item) => item.label);
    case "compare":
      return beat.comparison ? [beat.comparison.left.label, beat.comparison.right.label] : [];
    case "stamp":
    case "big_type": {
      const w = beatFocusWord(beat, words).toLocaleUpperCase("en-IN");
      return w ? [w] : [];
    }
    case "accent": {
      const w = beatFocusWord(beat, words);
      return w ? [w] : [];
    }
  }
}

/** Progress in [0, 1] for a stat counter so it lands on its exact value before the card leaves. */
export function counterProgressAtMs(startMs: number, endMs: number, cutMs: number): number {
  const span = Math.max(1, endMs - startMs);
  const holdTail = Math.min(250, span * 0.25);
  const countDuration = Math.max(1, Math.min(850, span - holdTail));
  const raw = Math.max(0, Math.min(1, (cutMs - startMs) / countDuration));
  if (raw >= 1) return 1;
  return 1 - (1 - raw) ** 4;
}

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

export interface CutawayProps {
  cutaway: Cutaway;
  beat: Beat;
  words: readonly TranscriptWord[];
  cutMs: number;
  width: number;
  height: number;
  /** Optional media inputs for the `question` polaroid window. */
  plan?: EditPlan;
  aspect?: AspectRatio;
  cutSrc?: string;
  frame?: number;
  fps?: number;
}

const CARD_GREENS = ["#1f8a57", "#2f9e68", "#176b45"] as const;

function cardBg(style: CSSProperties): CSSProperties {
  return { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", ...style };
}

// Keep the filmed room moving around the dark title area during long holds.
function titleBackdrop(cutaway: Cutaway, cutMs: number) {
  const progress = clamp01((cutMs - cutaway.startMs) / (cutaway.endMs - cutaway.startMs));
  const x = Math.round((cutaway.variant % 2 ? 1 - progress : progress) * 100);
  return [
    "linear-gradient(to bottom, transparent, #100d0b 31%, #100d0b 46%, transparent)",
    `radial-gradient(80% 110% at ${x}% 50%, rgba(63,42,26,.42), rgba(10,7,5,.86))`,
  ].join(",");
}

function StatCutaway({ beat, cutaway, cutMs, width }: CutawayProps) {
  const num = beat.numbers[0];
  if (!num) return null;
  const progress = counterProgressAtMs(cutaway.startMs, cutaway.endMs, cutMs);
  const shown = countUp(num.display, progress);
  const enter = easeOutCubic(clamp01((cutMs - cutaway.startMs) / 140));
  const size = fitSingleLine(num.display, "condensed", 700, 760, 240, 80, 0.005);
  const accent = cutaway.variant % 2 === 1 ? "#3fae77" : "#ffffff";
  return (
    <div
      data-cutaway="stat"
      data-cutaway-variant={cutaway.variant}
      style={cardBg({ background: titleBackdrop(cutaway, cutMs) })}
    >
      <div
        data-stat-value={shown}
        data-stat-progress={progress.toFixed(3)}
        style={{
          position: "absolute",
          left: Math.round((width - 820) / 2),
          top: 620,
          width: 820,
          textAlign: "center",
          ...reelFontCss("condensed", 700),
          fontSize: size,
          lineHeight: 1,
          letterSpacing: "0.005em",
          color: accent,
          textTransform: "uppercase",
          opacity: enter,
          transform: `scale(${1.24 - 0.24 * enter})`,
        }}
      >
        {shown}
      </div>
    </div>
  );
}

function QuestionCutaway({
  beat,
  words,
  cutaway,
  cutMs,
  plan,
  aspect,
  cutSrc,
  frame,
  fps,
}: CutawayProps) {
  const word = captionCase(beatFocusWord(beat, words), true);
  const label = word ? `${word}?` : "";
  const size = fitSingleLine(label || "?", "hand", 800, 320, 128, 56, -0.02);
  const polaroidIn = easeOutCubic(clamp01((cutMs - cutaway.startMs) / 420));
  const arrowIn = easeOutCubic(clamp01((cutMs - cutaway.startMs - 180) / 300));
  const textIn = clamp01((cutMs - cutaway.startMs - 260) / 300);
  const tilt = cutaway.variant % 2 === 0 ? -4 : 4;
  return (
    <div
      data-cutaway="question"
      data-cutaway-variant={cutaway.variant}
      style={cardBg({
        background: "radial-gradient(70% 50% at 68% 30%, #3fae77 0%, #1f8a57 46%, #125c39 100%)",
      })}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: [
            "linear-gradient(rgba(190,255,220,0.22) 2px, transparent 2px)",
            "linear-gradient(90deg, rgba(190,255,220,0.22) 2px, transparent 2px)",
            "linear-gradient(rgba(190,255,220,0.09) 1px, transparent 1px)",
            "linear-gradient(90deg, rgba(190,255,220,0.09) 1px, transparent 1px)",
          ].join(","),
          backgroundSize: "180px 180px, 180px 180px, 36px 36px, 36px 36px",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 110,
          top: 330,
          width: 470,
          height: 610,
          background: "#efe9dc",
          boxShadow: "0 30px 60px rgba(0,30,14,0.45)",
          padding: "26px 26px 0",
          opacity: polaroidIn,
          transform: `translateY(${Math.round((1 - polaroidIn) * 160)}px) rotate(${tilt + (1 - polaroidIn) * 6}deg)`,
        }}
      >
        <div
          style={{
            position: "relative",
            width: 418,
            height: 480,
            overflow: "hidden",
            background: "#222222",
          }}
        >
          {plan && aspect && frame !== undefined && fps !== undefined ? (
            <FootageLayer
              plan={plan}
              aspect={aspect}
              cutSrc={cutSrc ?? ""}
              frame={frame}
              fps={fps}
              width={418}
              height={480}
              applyCamera={false}
            />
          ) : null}
        </div>
      </div>
      <svg
        width="260"
        height="200"
        viewBox="0 0 260 200"
        style={{
          position: "absolute",
          left: 600,
          top: 620,
          clipPath: `inset(0% 0% 0% ${Math.round((1 - arrowIn) * 100)}%)`,
        }}
      >
        <path
          d="M240 150 C 200 40, 110 20, 30 70"
          fill="none"
          stroke="#ffffff"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M70 34 L26 72 L78 96"
          fill="none"
          stroke="#ffffff"
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {label ? (
        <div
          style={{
            position: "absolute",
            left: 590,
            top: 410,
            ...reelFontCss("hand", 800),
            fontSize: size,
            lineHeight: 0.92,
            letterSpacing: "-0.02em",
            color: "#ffffff",
            whiteSpace: "nowrap",
            transform: `rotate(${tilt === -4 ? -5 : 4}deg)`,
            clipPath: `inset(-10% ${Math.round((1 - textIn) * 100)}% -10% 0%)`,
          }}
        >
          {label}
        </div>
      ) : null}
    </div>
  );
}

function TornCardsPage({
  items,
  beat,
  cutaway,
  cutMs,
  kind,
  words,
}: {
  items: SpokenItem[];
  beat: Beat;
  cutaway: Cutaway;
  cutMs: number;
  kind: "list" | "compare" | "tiles";
  words: readonly TranscriptWord[];
}) {
  const shown = items.slice(0, kind === "compare" ? 2 : 3);
  const count = shown.length;
  const cardW = count === 2 ? 320 : 256;
  const cardH = count === 2 ? 480 : 440;
  const gap = count === 2 ? 56 : 28;
  const totalW = count * cardW + Math.max(0, count - 1) * gap;
  const startX = Math.round((960 - totalW) / 2);
  const seedBase = cutaway.variant * 13;
  const drift = (cutMs - cutaway.startMs) / (cutaway.endMs - cutaway.startMs);
  return (
    <div
      data-cutaway={kind}
      data-cutaway-variant={cutaway.variant}
      style={cardBg({ background: "#d7d7da" })}
    >
      {shown.map((item, idx) => {
        const wordStart = words[item.words.first]?.cutStartMs ?? cutaway.startMs;
        const arriveAt = Math.max(cutaway.startMs, wordStart - 50);
        const progress = easeOutCubic(clamp01((cutMs - arriveAt) / 380));
        const rotBase = count === 2 ? (idx === 0 ? -4 : 4) : ([-6, 2, 7][idx] ?? 0);
        const rot = cutaway.variant % 2 === 1 ? -rotBase : rotBase;
        const top = count === 2 ? 540 : ([580, 530, 600][idx] ?? 560);
        const concept = iconForItem(beat, item);
        // Measured lines, inside the torn edge, so no label can run past its card.
        const { lines, size } = fitBlock(item.label, "hand", 800, {
          width: cardW - 52,
          maxLines: 3,
          maxSize: 48,
          minSize: 24,
        });
        return (
          <div
            key={`${item.words.first}-${idx}`}
            style={{
              position: "absolute",
              left: startX + idx * (cardW + gap),
              top: top + (idx % 2 ? -1 : 1) * 36 * (drift - 0.5),
              width: cardW,
              height: cardH,
              opacity: progress,
              transform: `translateY(${Math.round((1 - progress) * 200)}px) rotate(${rot + (1 - progress) * rot * 2}deg)`,
            }}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: CARD_GREENS[(idx + cutaway.variant) % CARD_GREENS.length],
                clipPath: tornPolygon(seedBase + idx),
              }}
            />
            {concept ? (
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  top: 90,
                  width: cardW,
                  display: "flex",
                  justifyContent: "center",
                }}
              >
                <ReelIcon
                  name={concept.icon}
                  size={132}
                  color="#ffffff"
                  strokeWidth={2}
                  drawProgress={progress}
                />
              </div>
            ) : null}
            <div
              style={{
                position: "absolute",
                left: 26,
                top: concept ? 262 : 170,
                width: cardW - 52,
                textAlign: "center",
                ...reelFontCss("hand", 800),
                fontSize: size,
                lineHeight: 1.05,
                color: "#ffffff",
                whiteSpace: "pre",
              }}
            >
              {lines.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function FlowCutaway({ beat, cutaway, cutMs, words }: CutawayProps) {
  const shown = beat.items.slice(0, 3);
  return (
    <div
      data-cutaway="flow"
      data-cutaway-variant={cutaway.variant}
      style={cardBg({ background: "#d7d7da" })}
    >
      <div
        style={{
          position: "absolute",
          left: 110,
          top: 380,
          width: 780,
          display: "flex",
          flexDirection: "column",
          gap: 36,
          alignItems: "center",
        }}
      >
        {shown.map((item, idx) => {
          const wordStart = words[item.words.first]?.cutStartMs ?? cutaway.startMs;
          const progress = easeOutCubic(
            clamp01((cutMs - Math.max(cutaway.startMs, wordStart)) / 300),
          );
          const concept = iconForItem(beat, item);
          // Three strips have to fit one sheet, so a long label gets smaller type, not a taller strip.
          const box = { width: concept ? 530 : 630, minSize: 28 };
          const single = fitBlock(item.label, "sans", 700, { ...box, maxLines: 1, maxSize: 62 });
          const { lines, size } =
            single.size >= 38
              ? single
              : fitBlock(item.label, "sans", 700, { ...box, maxLines: 2, maxSize: 38 });
          return (
            <div
              key={idx}
              style={{
                width: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 20,
              }}
            >
              <div
                style={{
                  width: 720,
                  padding: "24px 36px",
                  background: CARD_GREENS[(idx + cutaway.variant) % CARD_GREENS.length],
                  clipPath: tornPolygon(cutaway.variant * 17 + idx),
                  display: "flex",
                  alignItems: "center",
                  gap: 28,
                  opacity: progress,
                  transform: `translateY(${Math.round((1 - progress) * 40)}px)`,
                }}
              >
                {concept ? (
                  <ReelIcon name={concept.icon} size={72} color="#ffffff" drawProgress={progress} />
                ) : null}
                <div
                  style={{
                    ...reelFontCss("sans", 700),
                    fontSize: size,
                    lineHeight: 1.2,
                    whiteSpace: "pre",
                    color: "#ffffff",
                  }}
                >
                  {lines.map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                </div>
              </div>
              {idx < shown.length - 1 ? (
                <svg width="48" height="44" viewBox="0 0 48 44" style={{ opacity: progress }}>
                  <path
                    d="M24 4 V36 M12 24 L24 36 L36 24"
                    fill="none"
                    stroke="#1f8a57"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BlackWordCutaway({
  beat,
  words,
  cutaway,
  cutMs,
  width,
  kind,
}: CutawayProps & { kind: "stamp" | "big_type" }) {
  const focus = beatFocusWord(beat, words).toLocaleUpperCase("en-IN");
  if (!focus) return null;
  const enter = easeOutCubic(clamp01((cutMs - cutaway.startMs) / 140));
  const size = fitSingleLine(
    focus,
    "condensed",
    700,
    760,
    kind === "big_type" ? 260 : 220,
    88,
    0.005,
  );
  const verdictColor =
    kind === "stamp" && beat.kinds.includes("verdict_no")
      ? "#d9694a"
      : kind === "stamp" && beat.kinds.includes("verdict_yes")
        ? "#3fae77"
        : "#ffffff";
  return (
    <div
      data-cutaway={kind}
      data-cutaway-variant={cutaway.variant}
      style={cardBg({ background: titleBackdrop(cutaway, cutMs) })}
    >
      <div
        style={{
          position: "absolute",
          left: Math.round((width - 820) / 2),
          top: 620,
          width: 820,
          textAlign: "center",
          ...reelFontCss("condensed", 700),
          fontSize: size,
          lineHeight: 1,
          letterSpacing: "0.005em",
          color: verdictColor,
          textTransform: "uppercase",
          opacity: enter,
          transform:
            kind === "stamp"
              ? `rotate(${cutaway.variant % 2 === 0 ? -4 : 4}deg) scale(${1.35 - 0.35 * enter})`
              : `scale(${1.25 - 0.25 * enter})`,
        }}
      >
        {focus}
      </div>
    </div>
  );
}

function AccentCutaway({ beat, words, cutaway, cutMs, width }: CutawayProps) {
  const focus = beatFocusWord(beat, words);
  if (!focus) return null;
  const enter = easeOutCubic(clamp01((cutMs - cutaway.startMs) / 220));
  const size = fitSingleLine(focus, "sans", 800, 700, 128, 58, -0.04);
  return (
    <div
      data-cutaway="accent"
      data-cutaway-variant={cutaway.variant}
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: Math.round((width - 780) / 2),
          top: 1120,
          width: 780,
          textAlign: "center",
          ...reelFontCss("sans", 800),
          fontSize: size,
          lineHeight: 1,
          letterSpacing: "-0.04em",
          color: cutaway.variant % 2 === 1 ? "#f5cf6b" : "#3fae77",
          textShadow: "0 6px 32px rgba(0,0,0,0.65)",
          opacity: enter,
          transform: `translateY(${Math.round((1 - enter) * 24)}px)`,
        }}
      >
        {focus}
      </div>
    </div>
  );
}

/** Exhaustive map from every `Graphic` id to its React component. */
export const CUTAWAY_COMPONENTS: Record<Graphic, (props: CutawayProps) => ReactNode> = {
  stat: StatCutaway,
  question: QuestionCutaway,
  list: (props) => <TornCardsPage {...props} items={props.beat.items} kind="list" />,
  compare: (props) =>
    props.beat.comparison ? (
      <TornCardsPage
        {...props}
        items={[props.beat.comparison.left, props.beat.comparison.right]}
        kind="compare"
      />
    ) : null,
  tiles: (props) => <TornCardsPage {...props} items={props.beat.items} kind="tiles" />,
  flow: FlowCutaway,
  stamp: (props) => <BlackWordCutaway {...props} kind="stamp" />,
  big_type: (props) => <BlackWordCutaway {...props} kind="big_type" />,
  accent: AccentCutaway,
};

/** Dispatches to the cutaway component named in `props.cutaway.graphic`. */
export function CutawayView(props: CutawayProps) {
  const Component = CUTAWAY_COMPONENTS[props.cutaway.graphic];
  return <>{Component(props)}</>;
}
