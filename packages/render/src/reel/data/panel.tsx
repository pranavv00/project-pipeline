import type { Beat } from "@studio/core";
import { cutawayText } from "../cutaways";
import { fitSingleLine, measureReelText } from "../fonts";
import { ReelIcon } from "../icon";
import {
  back,
  bold,
  fade,
  grey,
  italic,
  lime,
  mono,
  out,
  position,
  Tag,
  white,
  type Panel,
} from "./style";

function Phrase({ panel, question, icons }: { panel: Panel; question: boolean; icons: boolean }) {
  const { plan, beat, start, ms } = panel;
  const width = question ? 580 : 760;
  const words = plan.transcript.words
    .slice(beat.words.first, beat.words.last + 1)
    .map((w, i) => ({ text: w.roman, key: beat.words.first + i === beat.emphasis }));
  // Keep a contiguous window about the planned emphasis. No new wording or ranking.
  const focus = (beat.emphasis ?? beat.words.first) - beat.words.first;
  let first = focus,
    last = focus;
  // A question makes sense only whole, and three lines hold most of them.
  const limit = question ? 64 : 24;
  let remaining = limit - words[focus]!.text.length;
  while (remaining > 0) {
    const before = remaining;
    if (last + 1 < words.length && words[last + 1]!.text.length < remaining)
      remaining -= words[++last]!.text.length + 1;
    if (first > 0 && words[first - 1]!.text.length < remaining)
      remaining -= words[--first]!.text.length + 1;
    if (remaining === before) break;
  }
  const shown = words.slice(first, last + 1);
  if (question) {
    if (last < words.length - 1) shown.at(-1)!.text += "…";
    if (!shown.at(-1)!.text.endsWith("?")) shown.at(-1)!.text += "?";
    if (first > 0) shown[0]!.text = "…" + shown[0]!.text;
  }
  const widths = shown.map((w) =>
    w.key
      ? measureReelText(w.text, "serifItalic", 400, 118, -0.01)
      : measureReelText(w.text, "sans", 800, 100, -0.035),
  );
  const lineWidth = (parts: number[]) =>
    parts.reduce((sum, w) => sum + w, 0) + Math.max(0, parts.length - 1) * 26;
  // The breaks that leave the narrowest longest line.
  const length = shown.map((w) => w.text).join(" ").length;
  let breaks = [0, shown.length],
    longest = lineWidth(widths);
  const consider = (...at: number[]) => {
    const edges = [0, ...at, shown.length];
    const size = Math.max(
      ...at.map((_, i) => lineWidth(widths.slice(edges[i], edges[i + 1]))),
      lineWidth(widths.slice(at.at(-1))),
    );
    if (size < longest) [longest, breaks] = [size, edges];
  };
  if (length > 14)
    for (let i = 1; i < shown.length; i++) {
      consider(i);
      if (length > 40) for (let j = i + 1; j < shown.length; j++) consider(i, j);
    }
  const fontSize = Math.min(question || icons ? 84 : 128, Math.floor((width * 100) / longest));
  return (
    <div
      style={{
        ...position(question ? 330 : 120, question ? 560 : icons ? 624 : 490),
        ...bold,
        ...fade(start === 0 ? 200 : ms - start, 24),
        width,
        fontSize,
        lineHeight: 1.04,
        letterSpacing: "-.035em",
        whiteSpace: "nowrap",
        textAlign: !question && !icons && panel.accent ? "center" : "left",
      }}
    >
      {breaks
        .slice(1)
        .map((end, i) => shown.slice(breaks[i], end))
        .map((line, i) => (
          <div key={i}>
            {line.map((w, j) => (
              <span key={j}>
                {j ? " " : ""}
                <span
                  style={
                    w.key
                      ? { ...italic, color: lime, fontSize: "1.18em", letterSpacing: "-.01em" }
                      : undefined
                  }
                >
                  {w.text}
                </span>
              </span>
            ))}
          </div>
        ))}
    </div>
  );
}

// The kit breaks up repeated questions and icon blocks with a type-only beat.
function block(beat: Beat) {
  const kind = beat.kinds[0];
  if (kind === "statement" || kind === "emphasis")
    return beat.concepts.some((c) => c.name !== "person") ? "concepts" : "phrase";
  return kind;
}

function repeated(plan: Panel["plan"], beat: Beat) {
  const type = block(beat);
  if (type !== "concepts" && type !== "question") return false;
  let count = 0;
  for (let i = plan.beats.indexOf(beat) - 1; i >= 0 && block(plan.beats[i]!) === type; i--) count++;
  return count % 2 === 1;
}

/** Draw the leading beat kind above the persistent speaker card. */
export function TextPanel(panel: Panel) {
  const { plan, beat, ms, start, end, accent } = panel;
  const { words } = plan.transcript;
  const kind = beat.kinds[0];
  const elapsed = start === 0 ? Math.max(ms, 300) : ms - start;
  const at = (i: number) => Math.min(end - 500, Math.max(start + 20, words[i]!.cutStartMs - 100));
  if (repeated(plan, beat)) {
    const concept = beat.concepts.find((c) => c.name !== "person");
    return (
      <>
        {concept && <Tag text={words[concept.word]!.roman} accent={accent} elapsed={elapsed} />}
        <Phrase panel={panel} question={false} icons={false} />
      </>
    );
  }
  if (kind === "question") {
    const t = back(elapsed - 100, 240);
    return (
      <>
        <Tag
          text={plan.transcript.language === "en" ? "Question" : "Sawaal"}
          accent={accent}
          elapsed={elapsed}
        />
        <div
          style={{
            ...position(124, 460),
            ...bold,
            color: lime,
            fontSize: 330,
            lineHeight: 1,
            opacity: t,
            transformOrigin: "0 80%",
            transform: `translateY(${30 * (1 - t)}px) scale(${1.25 - 0.25 * t})`,
          }}
        >
          ?
        </div>
        <Phrase panel={panel} question icons={false} />
      </>
    );
  }
  if (kind === "compare" && beat.comparison) {
    const pair = [beat.comparison.left, beat.comparison.right];
    return (
      <>
        <Tag text="vs" accent={accent} elapsed={elapsed} />
        {pair.map((item, i) => {
          const t = out(
            ms - Math.max(at(item.words.first), at(pair[0]!.words.first) + 400 * i),
            300,
            4,
          );
          return (
            <div
              key={i}
              style={{
                ...position(i ? 558 : 120, 500),
                ...bold,
                color: i ? lime : grey,
                width: 330,
                height: 190,
                borderRadius: 26,
                border: "4px solid",
                background: "rgba(255,255,255,.05)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: Math.min(
                  ...item.label
                    .split(/\s+/)
                    .map((word) =>
                      fitSingleLine(word, "sans", 800, 290, item.label.includes(" ") ? 38 : 64, 28),
                    ),
                ),
                padding: "0 16px",
                boxSizing: "border-box",
                textAlign: "center",
                lineHeight: 1.08,
                overflowWrap: "anywhere",
                opacity: t,
                transform: `translateY(${60 * (1 - t)}px) scale(${1.3 - 0.3 * t})`,
              }}
            >
              {item.label}
            </div>
          );
        })}
        <svg
          width="86"
          height="50"
          style={{
            ...position(462, 570),
            clipPath: `inset(0 ${100 * (1 - out(elapsed - 400, 300))}% 0 0)`,
          }}
        >
          <path
            d="M4 25 H76 M58 8 L78 25 L58 42"
            fill="none"
            stroke={white}
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </>
    );
  }
  if ((kind === "verdict_no" || kind === "verdict_yes") && beat.emphasis !== null) {
    const word = cutawayText(beat, words, "accent")[0];
    if (word) {
      const size = fitSingleLine(word, "sans", 800, 740, 280, 48, -0.045);
      const age = ms - Math.min(end - 500, words[beat.emphasis]!.cutStartMs);
      const subject = words
        .slice(beat.emphasis + 1, Math.min(beat.words.last + 1, beat.emphasis + 3))
        .map((w) => w.roman)
        .join(" ");
      const t = out(age, 160, 5);
      return (
        <>
          <div
            style={{
              ...position(110, 440),
              ...bold,
              fontSize: size,
              lineHeight: 1,
              letterSpacing: "-.045em",
              color: kind === "verdict_no" ? "#ff4a36" : lime,
              opacity: t,
              transform: `scale(${1.5 - 0.5 * t})`,
            }}
          >
            {word}
          </div>
          <div
            style={{
              ...position(120, 470 + size * 1.02),
              ...italic,
              ...fade(age - 250),
              fontSize: fitSingleLine(subject, "serifItalic", 400, 760, 96, 32),
            }}
          >
            {subject}
          </div>
        </>
      );
    }
  }
  const items =
    kind === "list" || kind === "process"
      ? beat.items.map((item) => ({
          label: item.label,
          word: item.words.first,
          icon: beat.concepts.find((c) => c.word >= item.words.first && c.word <= item.words.last)
            ?.icon,
        }))
      : beat.concepts
          .filter((c) => c.name !== "person")
          .map((c) => ({ ...c, label: words[c.word]!.roman }));
  const cells = items.slice(0, 3);
  const labels = cells
    .map((c) => c.label)
    .join(" · ")
    .toUpperCase();
  // Long list labels need their own lines rather than a tiny shared legend.
  const wide =
    (kind === "list" || kind === "process") &&
    (measureReelText(labels, "mono", 500, 28, 0.08) > 768 ||
      cells.some((c) => !c.icon && measureReelText(c.label, "sans", 800, 28) > 135));
  return (
    <>
      {cells.map((c, i) => {
        const on = i === cells.length - 1;
        const t = back(ms - at(c.word), 200, 2.4);
        return (
          <div
            key={i}
            style={{
              ...position(120 + i * (wide ? 264 : 176), 410),
              width: wide ? 240 : 150,
              height: wide ? 188 : 150,
              flexDirection: "column",
              gap: 6,
              borderRadius: 24,
              border: `4px solid ${on ? lime : "rgba(255,255,255,.22)"}`,
              background: on ? "rgba(184,255,70,.12)" : "rgba(255,255,255,.05)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: t,
              transform: `scale(${0.4 + 0.6 * t})`,
            }}
          >
            {c.icon && (
              <ReelIcon
                name={c.icon}
                size={wide ? 44 : 84}
                color={on ? lime : white}
                strokeWidth={1.7}
              />
            )}
            {(!c.icon || wide) && (
              <span
                style={{
                  ...bold,
                  color: on ? lime : white,
                  width: wide ? 224 : 135,
                  lineHeight: 1.06,
                  textAlign: "center",
                  overflowWrap: "anywhere",
                  fontSize: wide ? 30 : fitSingleLine(c.label, "sans", 800, 135, 44, 28),
                }}
              >
                {c.label}
              </span>
            )}
          </div>
        );
      })}
      {cells.length > 0 && !wide && (
        <div
          style={{
            ...position(120, 578),
            ...mono,
            ...fade(ms - at(cells[0]!.word) - 300),
            color: grey,
            letterSpacing: ".08em",
            fontSize: fitSingleLine(labels, "mono", 500, 768, 28, 14, 0.08),
          }}
        >
          {labels}
        </div>
      )}
      <Phrase panel={panel} question={false} icons={cells.length > 0} />
    </>
  );
}
