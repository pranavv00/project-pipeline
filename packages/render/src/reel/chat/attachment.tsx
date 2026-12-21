import type { ReactNode } from "react";
import { counterProgressAtMs, cutawayText } from "../cutaways";
import { fitBlock, fitSingleLine, reelFontCss } from "../fonts";
import { ReelIcon } from "../icon";
import { back, clamp, partOnset, type CardProps } from "../motion";
import { countUp } from "../../remotion/motion";

/** Every attachment is this tall, so the thread below never jumps between cards. */
export const ATTACHMENT_H = 420;
const ink = "#15131f";
const violet = "#5b3df5";

function Text({
  children,
  width,
  max,
  lines: maxLines,
}: {
  children: string;
  width: number;
  max: number;
  lines: number;
}) {
  const { lines, size } = fitBlock(children, "lead", 700, {
    width,
    maxLines,
    maxSize: max,
    minSize: 34,
  });
  return (
    <div
      style={{ ...reelFontCss("lead", 700), fontSize: size, lineHeight: 1.15, whiteSpace: "pre" }}
    >
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </div>
  );
}

function Contents(card: CardProps): ReactNode {
  const { beat, cut, ms, plan } = card;
  const labels = cutawayText(beat, plan.transcript.words, cut.graphic);
  if (cut.graphic === "stat") {
    const shown = countUp(labels[0]!, counterProgressAtMs(cut.startMs, cut.endMs, ms));
    return (
      <div
        data-stat-value={shown}
        style={{
          ...reelFontCss("sans", 800),
          fontSize: fitSingleLine(labels[0]!, "sans", 800, 740, 240, 60, -0.05),
          letterSpacing: "-.05em",
          lineHeight: 1,
          color: violet,
          textAlign: "center",
          whiteSpace: "pre",
        }}
      >
        {shown}
      </div>
    );
  }
  if (cut.graphic === "compare" && beat.comparison) {
    return (
      <div style={{ display: "flex", gap: 24 }}>
        {[beat.comparison.left, beat.comparison.right].map((side, i) => {
          const p = back((ms - partOnset(card, side)) / 260, 1.8);
          return (
            <div
              key={i}
              style={{
                width: 368,
                height: 300,
                boxSizing: "border-box",
                padding: 24,
                display: "grid",
                placeItems: "center",
                textAlign: "center",
                borderRadius: 36,
                background: i ? violet : "#ebe6ff",
                color: i ? "#fff" : ink,
                opacity: 0.25 + 0.75 * clamp(p),
                transform: `scale(${0.9 + 0.1 * p})`,
              }}
            >
              <Text width={320} max={76} lines={3}>
                {side.label}
              </Text>
            </div>
          );
        })}
      </div>
    );
  }
  if (["tiles", "list", "flow"].includes(cut.graphic)) {
    return beat.items.slice(0, 3).map((part) => {
      const p = clamp((ms - partOnset(card, part)) / 180);
      return (
        <div
          key={part.words.first}
          data-chat-item={p > 0 ? "ticked" : "waiting"}
          style={{ display: "flex", alignItems: "center", gap: 26, height: 112 }}
        >
          <div
            style={{
              flex: "none",
              width: 68,
              height: 68,
              display: "grid",
              placeItems: "center",
              borderRadius: 22,
              boxSizing: "border-box",
              border: `6px solid ${violet}`,
              background: p > 0 ? violet : "transparent",
            }}
          >
            {p > 0 && <ReelIcon name="check" size={48} color="#fff" drawProgress={p} />}
          </div>
          <div style={{ opacity: 0.3 + 0.7 * p }}>
            <Text width={650} max={64} lines={1}>
              {part.label}
            </Text>
          </div>
        </div>
      );
    });
  }
  const verdict = beat.kinds.includes("verdict_no")
    ? "#d92b3a"
    : beat.kinds.includes("verdict_yes")
      ? "#0f8a4b"
      : ink;
  return (
    <div style={{ color: verdict, textAlign: "center" }}>
      <Text width={740} max={190} lines={1}>
        {labels[0] ?? ""}
      </Text>
    </div>
  );
}

/** A planned card, sent into the thread as an attachment. */
export function Attachment(card: CardProps) {
  return (
    <div
      data-cutaway={card.cut.graphic}
      style={{
        position: "absolute",
        inset: 0,
        boxSizing: "border-box",
        padding: "0 54px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        borderRadius: "46px 46px 46px 12px",
        background: "#fff",
        color: ink,
        boxShadow: "0 10px 26px rgba(40,24,110,.16)",
      }}
    >
      <Contents {...card} />
    </div>
  );
}
