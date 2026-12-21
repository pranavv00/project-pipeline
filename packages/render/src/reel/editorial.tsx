import { Fragment } from "react";
import { captionCase, CRAFT_RULES } from "@studio/core";
import type { Beat, EditPlan, TranscriptWord } from "@studio/core";
import { measureReelText, reelFontCss } from "./fonts";
import { frameToCutMs, type PixelRect } from "./footage";
import { FootageLayer } from "./footage-layer";
import type { LookRenderProps } from "./minimal";

/** Deterministic integer hash matching `reelkit.py`'s `pick`. */
function pick(salt: string, key: string, modulo: number): number {
  let h = 2166136261;
  const s = `${salt}|${key}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % Math.max(1, modulo);
}

/**
 * The four non-overlapping `(card, type)` layouts from `kit/scripts/styles/editorial.py`.
 * Text stays clear of the tilted rounded footage card in every layout.
 */
export const EDITORIAL_LAYOUTS = [
  { card: { x: 600, y: 380, rot: 3, scale: 1 }, type: { x: 120, y: 400, w: 450, h: 760 } },
  { card: { x: 325, y: 330, rot: -2, scale: 0.86 }, type: { x: 120, y: 900, w: 660, h: 340 } },
  { card: { x: 590, y: 930, rot: 4, scale: 1 }, type: { x: 120, y: 390, w: 760, h: 440 } },
  { card: { x: 70, y: 910, rot: -3, scale: 1 }, type: { x: 120, y: 390, w: 760, h: 440 } },
] as const;

const { openingPadMs } = CRAFT_RULES.first_frame_designed.threshold;
const CARD_W = 430;
const CARD_H = 560;
const CARD_DRIFT_X = 4;
const CARD_DRIFT_Y = 6;
const CARD_DRIFT_PERIOD_MS = 2400;
const SIZES = [120, 112, 104, 96, 88, 80, 74, 68, 62, 56] as const;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const stripTrailPunct = (s: string) => s.replace(/[.,!?;:]+$/u, "");

interface BeatWindow {
  beat: Beat;
  index: number;
  startMs: number;
  endMs: number;
  words: Array<{ index: number; word: TranscriptWord }>;
  emphasisIndex: number | null;
  markerIndex: number | null;
  leadCount: number;
  layoutIndex: number;
  cardPose: { x: number; y: number; rot: number; scale: number };
  typeBox: PixelRect;
  fontSize: number;
  lines: Array<Array<{ index: number; word: TranscriptWord }>>;
}

type PageWord = BeatWindow["words"][number];

const spaceEm = measureReelText(" ", "sans", 800, 1, -0.035);

/** Measure once in em, then reflow the same advances across all four layouts. */
function measurePage(words: PageWord[], emphasis: number, marker: number | null) {
  return words.map((entry) => {
    const text = entry.word.roman;
    const width =
      entry.index === emphasis
        ? measureReelText(text, "serifItalic", 400, 1.18, -0.01) + 0.08
        : measureReelText(text, "sans", 800, 1, -0.035) + (entry.index === marker ? 0.1 : 0);
    return { entry, width };
  });
}

function fitMeasuredBlock(
  measured: ReturnType<typeof measurePage>,
  hasLead: boolean,
  box: PixelRect,
) {
  const available = box.h - (hasLead ? 72 : 0) - 16;
  for (const size of SIZES) {
    const lines: PageWord[][] = [];
    let lineWidth = 0;
    for (const { entry, width } of measured) {
      if (!lines.length || lineWidth + (spaceEm + width) * size > box.w) {
        lines.push([]);
        lineWidth = 0;
      }
      lines.at(-1)!.push(entry);
      lineWidth += (width + (lineWidth ? spaceEm : 0)) * size;
    }
    if (
      size === 56 ||
      (measured.every((w) => w.width * size <= box.w) && lines.length * size * 1.05 <= available)
    ) {
      return { size, lines };
    }
  }
  throw new Error("No editorial sizes configured");
}

/**
 * Computes deterministic layout, pose, emphasis, marker and line wrapping for
 * every beat in an `editorial` plan. Exported for geometry tests.
 */
export function buildEditorialWindows(plan: EditPlan): BeatWindow[] {
  const allWords = plan.transcript.words;
  const seedKey = allWords[0]?.roman ?? "reel";
  const step = 1 + pick("ed-step", seedKey, 2) * 2;
  const startOffset = pick("ed-layout", seedKey, 4);
  const order = [0, 1, 2, 3].map((k) => (startOffset + k * step) % 4);
  let prevLayout = -1;

  // Long analysis beats can span two or three pages. Balance the remainder
  // instead of stranding a single word on the next page.
  const sentences: Beat[] = [];
  for (const beat of plan.beats) {
    const previous = sentences.at(-1);
    const { first, last } = beat.words;
    // A one-word tail at the analysis word cap belongs on the preceding page.
    if (
      previous &&
      first === last &&
      allWords[last]!.cutEndMs - allWords[previous.words.last]!.cutEndMs < 1000 &&
      !/[.?!]$/.test(allWords[previous.words.last]!.roman)
    ) {
      previous.words.last = last;
      previous.numbers.push(...beat.numbers);
      previous.concepts.push(...beat.concepts);
      previous.emphasis = beat.emphasis ?? previous.emphasis;
    } else {
      sentences.push({
        ...beat,
        words: { first, last },
        numbers: [...beat.numbers],
        concepts: [...beat.concepts],
      });
    }
  }
  const pages = sentences.flatMap((beat) => {
    const parts: Beat[] = [];
    let first = beat.words.first;
    while (first <= beat.words.last) {
      const remaining = beat.words.last - first + 1;
      const duration = allWords[beat.words.last]!.cutEndMs - allWords[first]!.cutStartMs;
      const count = Math.max(Math.ceil(remaining / 9), Math.ceil(duration / 3400));
      let last = Math.min(beat.words.last, first + Math.max(3, Math.ceil(remaining / count)) - 1);
      if (beat.words.last - last < 3 && remaining <= 9) last = beat.words.last;
      if (last < beat.words.last) {
        for (let j = last; j >= first + 3; j--) {
          if (/[,;:]$/.test(allWords[j]!.roman) && beat.words.last - j >= 3) {
            last = j;
            break;
          }
        }
      }
      parts.push({ ...beat, words: { first, last } });
      first = last + 1;
    }
    return parts;
  });

  const beatBounds = pages.map((beat, i) => {
    const startMs =
      i === 0
        ? 0
        : Math.min(
            Math.max(
              allWords[beat.words.first]!.cutStartMs - 80,
              allWords[pages[i - 1]!.words.last]!.cutEndMs + 120,
            ),
            allWords[beat.words.first]!.cutStartMs + 250,
          );
    return startMs;
  });

  return pages.map((beat, i) => {
    const words = allWords.slice(beat.words.first, beat.words.last + 1).map((word, offset) => ({
      index: beat.words.first + offset,
      word: { ...word, roman: captionCase(word.roman) },
    }));
    const question = beat.kinds.includes("question") && pages[i + 1]?.id !== beat.id;
    const emphasisIndex =
      words.find((w) => w.index === beat.emphasis)?.index ??
      words.reduce((best, w) =>
        stripTrailPunct(w.word.roman).length > stripTrailPunct(best.word.roman).length ? w : best,
      ).index;
    // Marker: first spoken number word or concept word distinct from emphasis.
    let markerIndex: number | null = null;
    const candidates = [
      ...beat.numbers.map((n) => n.words.first),
      ...beat.concepts.filter((c) => c.name !== "person").map((c) => c.word),
    ];
    for (const c of candidates) {
      if (c >= beat.words.first && c <= beat.words.last && c !== emphasisIndex) {
        markerIndex = c;
        break;
      }
    }
    if (markerIndex === null) {
      markerIndex =
        words.find(
          ({ index, word }) => index !== emphasisIndex && stripTrailPunct(word.roman).length >= 9,
        )?.index ?? null;
    }
    for (const { word, index } of words) {
      if (index === emphasisIndex || index === markerIndex)
        word.roman = stripTrailPunct(word.roman);
      if (question && index === beat.words.last) word.roman = stripTrailPunct(word.roman) + "?";
    }
    // Only subordinate a short introductory clause. Never leave the page
    // waiting for the headline while an arbitrary prefix is spoken.
    const intro = words.findIndex(({ word }) => /[,;:]$/.test(word.roman)) + 1;
    const leadCount =
      intro >= 2 &&
      intro <= 4 &&
      words.length - intro >= 3 &&
      words[intro]!.word.cutStartMs - words[0]!.word.cutStartMs <= 600 &&
      words
        .slice(0, intro)
        .every(({ index }) => index !== emphasisIndex && index !== markerIndex) &&
      measureReelText(
        words
          .slice(0, intro)
          .map((w) => w.word.roman)
          .join(" "),
        "lead",
        600,
        40,
      ) <= 450
        ? intro
        : 0;
    const measured = measurePage(words.slice(leadCount), emphasisIndex, markerIndex);

    let chosen: {
      layoutIndex: number;
      size: number;
      lines: Array<Array<{ index: number; word: TranscriptWord }>>;
    } | null = null;
    for (let k = 0; k < 4; k++) {
      const li = order[(i + k) % 4]!;
      if (li === prevLayout) continue;
      const box = EDITORIAL_LAYOUTS[li]!.type;
      const fit = fitMeasuredBlock(measured, leadCount > 0, box);
      if (!chosen || fit.size > chosen.size) {
        chosen = { layoutIndex: li, size: fit.size, lines: fit.lines };
      }
      if (chosen.size === SIZES[0]) break;
    }
    if (!chosen) throw new Error("no editorial layout differs from the previous one");
    prevLayout = chosen.layoutIndex;
    const layout = EDITORIAL_LAYOUTS[chosen.layoutIndex]!;
    const tiltNudge = (pick("ed-tilt", beat.id, 2) ? 1 : -1) * (layout.card.rot > 0 ? 1 : -1);
    const cardPose = {
      x: layout.card.x,
      y: layout.card.y,
      rot: Math.max(-4, Math.min(4, layout.card.rot + tiltNudge)),
      scale: layout.card.scale,
    };
    const blockHeight = (leadCount ? 72 : 0) + chosen.lines.length * chosen.size * 1.05;
    const top =
      layout.type.y + (chosen.layoutIndex >= 2 ? Math.max(0, layout.type.h - blockHeight - 16) : 0);
    const startMs = beatBounds[i]!;
    const endMs = i === pages.length - 1 ? plan.cut.cutDurationMs : beatBounds[i + 1]!;
    return {
      beat,
      index: i,
      startMs,
      endMs,
      words,
      emphasisIndex,
      markerIndex,
      leadCount,
      layoutIndex: chosen.layoutIndex,
      cardPose,
      typeBox: { ...layout.type, y: top, h: layout.type.h - (top - layout.type.y) },
      fontSize: chosen.size,
      lines: chosen.lines,
    };
  });
}

function UnderlineSvg({ progress }: { progress: number }) {
  return (
    <svg
      viewBox="0 0 200 20"
      preserveAspectRatio="none"
      style={{
        position: "absolute",
        left: "-4%",
        width: "108%",
        bottom: -16,
        height: 24,
        pointerEvents: "none",
        overflow: "visible",
        clipPath: `inset(-20% ${Math.round((1 - progress) * 100)}% -20% 0%)`,
      }}
    >
      <path
        d="M3 12 C 38 3, 74 18, 112 9 S 172 5, 197 11"
        fill="none"
        stroke="#d9694a"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function RingSvg({ progress }: { progress: number }) {
  return (
    <svg
      viewBox="0 0 200 100"
      preserveAspectRatio="none"
      style={{
        position: "absolute",
        left: "-12%",
        width: "124%",
        top: "-6%",
        height: "120%",
        pointerEvents: "none",
        overflow: "visible",
        clipPath: `inset(-20% ${Math.round((1 - progress) * 100)}% -20% 0%)`,
      }}
    >
      <path
        d="M36 22 C 82 2, 158 6, 184 36 C 204 62, 172 92, 108 95 C 48 98, 6 80, 12 48 C 16 28, 44 14, 78 12"
        fill="none"
        stroke="#d9694a"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * The `editorial` look (`docs/research/kinoedits-skills-inventory.md` §2.14 and
 * `kit/scripts/styles/editorial.py`):
 * - Cream vignetted page `#f6f1e7`, ink `#1a1613`, coral `#d9694a`/`#c2553a`, yellow marker `#f5cf6b`.
 * - Rounded tilted footage card (`430x560`) moving once per beat (`500 ms`, cubic in-out),
 *   no camera punches.
 * - Every spoken word set large as it is spoken (replaces separate caption track).
 * - Coral `Newsreader` italic emphasis with clip-wiped SVG ring or underline, yellow marker sweep.
 */
export function EditorialReel({
  plan,
  aspect,
  cutSrc,
  frame,
  fps,
  width,
  height,
}: LookRenderProps) {
  const cutMs = frameToCutMs(frame, fps, plan.cut.cutDurationMs);
  const totalFrames = Math.max(1, Math.round((plan.cut.cutDurationMs * fps) / 1000));
  const isFinalFrame = frame >= totalFrames - 1;
  const windows = buildEditorialWindows(plan);
  const active = windows.find((w) => cutMs >= w.startMs && cutMs < w.endMs) ?? windows.at(-1)!;
  const prev = active.index > 0 ? windows[active.index - 1]! : active;

  // Card glides once per beat over 500 ms with cubic in-out easing.
  const glideT =
    active.index === 0
      ? 1
      : easeInOutCubic(Math.max(0, Math.min(1, (cutMs - active.startMs) / 500)));
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  // Gentle constant-speed orbital drift keeps beat lead-ins and calm frames visibly alive.
  const driftPhase = (cutMs / CARD_DRIFT_PERIOD_MS) * Math.PI * 2;
  const cardX =
    lerp(prev.cardPose.x, active.cardPose.x, glideT) + Math.cos(driftPhase) * CARD_DRIFT_X;
  const cardY =
    lerp(prev.cardPose.y, active.cardPose.y, glideT) + Math.sin(driftPhase) * CARD_DRIFT_Y;
  const cardRot = lerp(prev.cardPose.rot, active.cardPose.rot, glideT);
  const cardScale = lerp(prev.cardPose.scale, active.cardPose.scale, glideT);

  const ruleProgress = easeOutCubic(Math.max(0, Math.min(1, cutMs / 900)));
  const footProgress = Math.max(0, Math.min(1, cutMs / Math.max(1, plan.cut.cutDurationMs)));
  const topicLabel =
    plan.beats.flatMap((b) => b.concepts).find((c) => c.name !== "person")?.name ?? "Note";
  const leadWords = active.words.slice(0, active.leadCount);
  const beatExitOpacity =
    active.index < windows.length - 1 && cutMs > active.endMs - 200
      ? Math.max(0, (active.endMs - cutMs) / 200)
      : 1;
  const isQuestion =
    active.beat.kinds.includes("question") && windows[active.index + 1]?.beat.id !== active.beat.id;
  const useRing = isQuestion || active.index % 2 === 1;

  const renderWord = (entry: { index: number; word: TranscriptWord }, allowEmphasis: boolean) => {
    const isEm = allowEmphasis && entry.index === active.emphasisIndex;
    const isMk = allowEmphasis && !isEm && entry.index === active.markerIndex;
    const rawAppear = (cutMs - (entry.word.cutStartMs - 20)) / 180;
    const appear =
      isFinalFrame || (active.index === 0 && entry.word.cutStartMs < openingPadMs)
        ? 1
        : easeOutCubic(Math.max(0, Math.min(1, rawAppear)));
    const markProgress = isFinalFrame
      ? 1
      : easeOutCubic(Math.max(0, Math.min(1, (cutMs - (entry.word.cutStartMs + 60)) / 220)));
    const strokeProgress = isFinalFrame
      ? 1
      : easeOutCubic(Math.max(0, Math.min(1, (cutMs - (entry.word.cutStartMs + 100)) / 300)));
    const text = entry.word.roman;
    return (
      <span
        key={entry.index}
        data-reel-word={entry.index}
        data-reel-word-emphasis={isEm ? "true" : "false"}
        data-reel-word-marker={isMk ? "true" : "false"}
        style={{
          display: "inline-block",
          position: "relative",
          maxWidth: "100%",
          whiteSpace: "normal",
          overflowWrap: "anywhere",
          opacity: 0.32 + 0.68 * appear,
          transform: `translateY(${Math.round((1 - appear) * 8)}px)`,
          ...(isEm
            ? {
                ...reelFontCss("serifItalic", 400),
                fontSize: "1.18em",
                letterSpacing: "-0.01em",
                lineHeight: 0.88,
                color: "#c2553a",
                paddingRight: "0.06em",
              }
            : {}),
          ...(isMk
            ? {
                padding: "0 0.1em",
                marginLeft: "-0.1em",
                borderRadius: 8,
                backgroundImage: "linear-gradient(#f5cf6b, #f5cf6b)",
                backgroundRepeat: "no-repeat",
                backgroundPosition: "0 62%",
                backgroundSize: `${Math.round(markProgress * 100)}% 66%`,
              }
            : {}),
        }}
      >
        {text}
        {isEm ? (
          useRing ? (
            <RingSvg progress={strokeProgress} />
          ) : (
            <UnderlineSvg progress={strokeProgress} />
          )
        ) : null}
      </span>
    );
  };

  return (
    <div
      data-reel-look="editorial"
      data-reel-beat={active.beat.id}
      data-reel-cut-ms={cutMs}
      style={{
        position: "relative",
        width,
        height,
        overflow: "hidden",
        backgroundImage:
          "radial-gradient(120% 80% at 50% 42%, #fbf7ef 0%, #f6f1e7 55%, #ece5d6 100%)",
        color: "#1a1613",
      }}
    >
      {/* Header strip */}
      <div
        style={{
          position: "absolute",
          left: 120,
          top: 300,
          width: 768,
          height: 40,
          display: "flex",
          alignItems: "center",
          gap: 22,
          ...reelFontCss("mono", 500),
          fontSize: 28,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          color: "rgba(26, 22, 19, 0.66)",
        }}
      >
        <span>{topicLabel}</span>
        <i
          style={{
            flex: 1,
            height: 2,
            background: "rgba(26, 22, 19, 0.22)",
            transform: `scaleX(${ruleProgress})`,
            transformOrigin: "0 50%",
          }}
        />
        <span style={{ width: 58, textAlign: "right" }}>
          {String(active.index + 1).padStart(2, "0")}
        </span>
      </div>

      {/* Tilted rounded footage card — no camera punches */}
      <div
        data-reel-editorial-card
        data-reel-card-box={`${Math.round(cardX)},${Math.round(cardY)},${Math.round(CARD_W * cardScale)},${Math.round(CARD_H * cardScale)}`}
        style={{
          position: "absolute",
          left: cardX,
          top: cardY,
          width: CARD_W,
          height: CARD_H,
          borderRadius: 28,
          overflow: "hidden",
          background: "#1b1a18",
          boxShadow: "0 2px 4px rgba(40,28,16,0.18), 0 28px 60px rgba(40,28,16,0.28)",
          transform: `rotate(${cardRot.toFixed(2)}deg) scale(${cardScale.toFixed(3)})`,
          transformOrigin: "50% 50%",
        }}
      >
        <FootageLayer
          plan={plan}
          aspect={aspect}
          cutSrc={cutSrc}
          frame={frame}
          fps={fps}
          width={CARD_W}
          height={CARD_H}
        />
      </div>

      {/* Sentence typography (replaces separate caption track) */}
      <div
        data-reel-caption-box={`${active.typeBox.x},${active.typeBox.y},${active.typeBox.w},${active.typeBox.h}`}
        data-reel-font-size={active.fontSize}
        style={{
          position: "absolute",
          left: active.typeBox.x,
          top: active.typeBox.y,
          width: active.typeBox.w,
          opacity: beatExitOpacity,
          transform: `translateY(${Math.round((1 - beatExitOpacity) * -28)}px)`,
        }}
      >
        {leadWords.length > 0 ? (
          <div
            style={{
              ...reelFontCss("lead", 600),
              fontSize: 40,
              lineHeight: 1.24,
              color: "rgba(26, 22, 19, 0.62)",
              marginBottom: 22,
              whiteSpace: "nowrap",
            }}
          >
            {leadWords.map((entry, idx) => (
              <Fragment key={entry.index}>
                {idx > 0 ? " " : null}
                {renderWord(entry, false)}
              </Fragment>
            ))}
          </div>
        ) : null}
        <div
          style={{
            ...reelFontCss("sans", 800),
            fontSize: active.fontSize,
            lineHeight: 1.05,
            letterSpacing: "-0.035em",
            color: "#1a1613",
          }}
        >
          {active.lines.map((line, lineIdx) => (
            <div key={lineIdx} style={{ whiteSpace: "nowrap" }}>
              {line.map((entry, wordIdx) => (
                <Fragment key={entry.index}>
                  {wordIdx > 0 ? " " : null}
                  {renderWord(entry, true)}
                </Fragment>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Footer progress bar */}
      <div
        style={{
          position: "absolute",
          left: 120,
          top: 1700,
          width: 840,
          height: 2,
          background: "rgba(26, 22, 19, 0.16)",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: -2,
            width: 840,
            height: 6,
            borderRadius: 3,
            background: "#d9694a",
            transform: `scaleX(${footProgress})`,
            transformOrigin: "0 50%",
          }}
        />
      </div>
    </div>
  );
}
