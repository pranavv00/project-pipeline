import { counterProgressAtMs, cutawayText } from "../cutaways";
import { fitBlock, fitSingleLine, measureReelText, reelFontCss } from "../fonts";
import { back, easeOut, partOnset, type CardProps } from "../motion";
import { countUp } from "../../remotion/motion";
import { boil, linePen, loopPen, Stroke, underlinePen } from "./strokes";

/** Where the page's top edge rests. The speaker is reframed above it. */
export const NOTEBOOK_TOP = 940;
const ink = "#1d2440";
const red = "#e0312f";
const hand = { ...reelFontCss("hand", 800), whiteSpace: "pre" } as const;

function Big({ card, text, value }: { card: CardProps; text: string; value?: string }) {
  const { cut, ms } = card;
  const size = fitSingleLine(text, "hand", 800, 720, 250, 60, -0.03);
  const width = Math.min(760, measureReelText(text, "hand", 800, size, -0.03) + 90);
  const seed = boil(ms);
  const drawn = easeOut((ms - cut.startMs - 320) / 360);
  const looped = cut.graphic === "stat" || cut.graphic === "question";
  const pen = looped ? loopPen(seed + cut.variant) : underlinePen(seed + cut.variant);
  return (
    <div style={{ display: "grid", placeItems: "center", height: "100%" }}>
      <div style={{ position: "relative", width, textAlign: "center" }}>
        <div
          data-stat-value={value}
          style={{ ...hand, fontSize: size, lineHeight: 1.15, letterSpacing: "-.03em" }}
        >
          {value ?? text}
        </div>
        <Stroke
          pens={[pen]}
          progress={drawn}
          color={red}
          width={12}
          style={
            looped
              ? { left: "-4%", top: "-6%", width: "108%", height: "112%" }
              : { left: "4%", top: "88%", width: "92%", height: "20%" }
          }
        />
      </div>
    </div>
  );
}

function Rows({ card }: { card: CardProps }) {
  const { beat, cut, ms } = card;
  const compare = cut.graphic === "compare" && beat.comparison;
  const parts = compare ? [compare.left, compare.right] : beat.items.slice(0, 3);
  const seed = boil(ms);
  return parts.map((part, i) => {
    const age = ms - partOnset(card, part);
    const { lines, size } = fitBlock(part.label, "hand", 800, {
      width: 640,
      maxLines: 1,
      maxSize: 80,
      minSize: 40,
    });
    return (
      <div
        key={part.words.first}
        data-marker-item={age >= 0 ? "written" : "waiting"}
        style={{
          position: "relative",
          height: 130,
          display: "flex",
          alignItems: "center",
          gap: 34,
        }}
      >
        <div style={{ position: "relative", width: 76, height: 76, flex: "none" }}>
          {cut.graphic === "flow" ? (
            <>
              <div style={{ ...hand, fontSize: 56, lineHeight: "76px", textAlign: "center" }}>
                {i + 1}
              </div>
              <Stroke
                pens={[loopPen(seed + i)]}
                progress={easeOut(age / 260)}
                color={red}
                width={8}
                style={{ inset: 0, width: "100%", height: "100%" }}
              />
            </>
          ) : (
            <>
              <Stroke
                pens={[
                  linePen(6, 8, 94, 5, seed),
                  linePen(94, 5, 92, 94, seed + 1),
                  linePen(92, 94, 7, 92, seed + 2),
                  linePen(7, 92, 6, 8, seed + 3),
                ]}
                color={ink}
                width={7}
                style={{ inset: 0, width: "100%", height: "100%" }}
              />
              <Stroke
                pens={[
                  [
                    ...linePen(12, 48, 42, 82, seed),
                    ...linePen(42, 82, 104, -8, seed + 5).slice(1),
                  ],
                ]}
                progress={easeOut((age - 80) / 220)}
                color={red}
                width={13}
                style={{ inset: 0, width: "100%", height: "100%" }}
              />
            </>
          )}
        </div>
        <div
          style={{
            ...hand,
            fontSize: size,
            lineHeight: 1.1,
            // The label is written on from the left as it is said.
            clipPath: `inset(-20% ${100 * (1 - easeOut(age / 260))}% -20% 0)`,
          }}
        >
          {lines.join(" ")}
        </div>
      </div>
    );
  });
}

/** A ruled notebook page with a planned card written on it. */
export function Notebook(card: CardProps) {
  const { beat, cut, ms, plan } = card;
  const p = back((ms - cut.startMs) / 300, 1.1);
  const [text = ""] = cutawayText(beat, plan.transcript.words, cut.graphic);
  const listed = ["tiles", "list", "flow", "compare"].includes(cut.graphic);
  const value =
    cut.graphic === "stat"
      ? countUp(text, counterProgressAtMs(cut.startMs, cut.endMs, ms))
      : undefined;
  return (
    <div
      data-cutaway={cut.graphic}
      style={{
        position: "absolute",
        left: -30,
        top: NOTEBOOK_TOP,
        width: 1140,
        height: 1060,
        color: ink,
        background:
          "linear-gradient(90deg,transparent 118px,rgba(224,49,47,.5) 118px 122px,transparent 122px),repeating-linear-gradient(180deg,transparent 0 82px,rgba(60,90,190,.28) 82px 85px),#fffdf2",
        boxShadow: "0 -18px 50px rgba(0,0,0,.45)",
        transform: `translateY(${1000 * (1 - p)}px) rotate(${(cut.variant % 2 ? 1 : -1) * 1.2}deg)`,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 158,
          top: 64,
          width: 770,
          height: 420,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        {listed ? <Rows card={card} /> : <Big card={card} text={text} value={value} />}
      </div>
    </div>
  );
}
