import type { ReactNode } from "react";
import { counterProgressAtMs, cutawayText } from "../cutaways";
import { fitBlock, fitSingleLine, reelFontCss } from "../fonts";
import { easeOut, noise, partOnset, type CardProps } from "../motion";
import { countUp } from "../../remotion/motion";

const mono = { ...reelFontCss("mono", 500), textTransform: "uppercase" } as const;

function Lines({
  text,
  width,
  max,
  lines: maxLines,
}: {
  text: string;
  width: number;
  max: number;
  lines: number;
}) {
  const { lines, size } = fitBlock(text.toLocaleUpperCase("en-IN"), "mono", 500, {
    width,
    maxLines,
    maxSize: max,
    minSize: 40,
  });
  return (
    <div style={{ ...mono, fontSize: size, lineHeight: 1.15, whiteSpace: "pre" }}>
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </div>
  );
}

function Contents(card: CardProps) {
  const { beat, cut, ms, plan } = card;
  const labels = cutawayText(beat, plan.transcript.words, cut.graphic);
  if (cut.graphic === "stat") {
    const shown = countUp(labels[0]!, counterProgressAtMs(cut.startMs, cut.endMs, ms));
    return (
      <div
        data-stat-value={shown}
        style={{
          ...reelFontCss("condensed", 700),
          fontSize: fitSingleLine(labels[0]!.toUpperCase(), "condensed", 700, 840, 400, 90),
          lineHeight: 0.9,
          textTransform: "uppercase",
          whiteSpace: "pre",
          textShadow: "10px 0 0 rgba(255,0,64,.8),-10px 0 0 rgba(0,229,255,.8)",
        }}
      >
        {shown}
      </div>
    );
  }
  const parts =
    cut.graphic === "compare" && beat.comparison
      ? [beat.comparison.left, beat.comparison.right]
      : ["tiles", "list", "flow"].includes(cut.graphic)
        ? beat.items.slice(0, 3)
        : [];
  if (parts.length) {
    const onsets = parts.map((part) => partOnset(card, part));
    const selected = onsets.findLastIndex((t) => t <= ms);
    return parts.map((part, i) => {
      const on = i === selected;
      return (
        <div
          key={part.words.first}
          data-tape-item={on ? "selected" : "idle"}
          style={{
            display: "flex",
            gap: 24,
            alignItems: "center",
            padding: "16px 22px",
            marginBottom: 14,
            background: on ? "#fff" : "transparent",
            color: on ? "#1420c4" : "#fff",
            opacity: i <= selected ? 1 : 0.3,
          }}
        >
          <div style={{ ...mono, fontSize: 54, lineHeight: 1.15 }}>
            {cut.graphic === "compare" ? "AB"[i] : i + 1}
          </div>
          <Lines text={part.label} width={690} max={64} lines={parts.length > 2 ? 1 : 2} />
        </div>
      );
    });
  }
  // One spoken word fills the menu for a question, a verdict or an emphasis.
  const word = (labels[0] ?? "").toLocaleUpperCase("en-IN");
  return (
    <div
      style={{
        ...reelFontCss("condensed", 700),
        fontSize: fitSingleLine(word, "condensed", 700, 840, 430, 90),
        lineHeight: 0.9,
        whiteSpace: "pre",
        textShadow: "10px 0 0 rgba(255,0,64,.8),-10px 0 0 rgba(0,229,255,.8)",
      }}
    >
      {word}
    </div>
  );
}

/** The recorder's blue menu page, with the speaker still playing in a window under it. */
export function TapeMenu({
  strength,
  children,
  ...card
}: CardProps & { strength: number; children: ReactNode }) {
  const { cut, ms } = card;
  const enter = easeOut((ms - cut.startMs) / 160);
  const jitter = strength * 60 * (noise(Math.floor(ms / 33)) - 0.5);
  return (
    <div
      data-cutaway={cut.graphic}
      style={{
        position: "absolute",
        inset: 0,
        background: "linear-gradient(180deg,#1a28e0,#0f179e)",
        color: "#fff",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 72,
          top: 350,
          width: 860,
          height: 420,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          opacity: enter,
          transform: `translateX(${jitter}px)`,
        }}
      >
        <Contents {...card} />
      </div>
      <div
        style={{
          position: "absolute",
          left: cut.variant % 2 ? 432 : 72,
          top: 790,
          width: 500,
          height: 560,
          overflow: "hidden",
          outline: "8px solid #fff",
        }}
      >
        {children}
      </div>
    </div>
  );
}
