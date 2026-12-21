import type { Beat, Cutaway, EditPlan } from "@studio/core";
import { CutawayView, cutawayText } from "../cutaways";
import { fitSingleLine, reelFontCss } from "../fonts";
import { ReelIcon } from "../icon";
import { ICONS } from "../../remotion/icons";
import { back, clamp, swap } from "./motion";

const pink = "#f04ade";
export const olive = "#5d6a10";
const grey = "#a2a2a8";

interface PageProps {
  plan: EditPlan;
  beat: Beat;
  cut: Cutaway;
  ms: number;
}

function Label({ text }: { text: string }) {
  return (
    <div
      style={{
        ...reelFontCss("mono", 500),
        fontSize: 28,
        color: grey,
        textTransform: "uppercase",
        letterSpacing: ".08em",
        marginBottom: 12,
        overflowWrap: "anywhere",
      }}
    >
      {text}
    </div>
  );
}

function Cells({ beat, age }: { beat: Beat; age: number }) {
  return (
    <div style={{ display: "flex", gap: 14, marginBottom: 28 }}>
      {beat.concepts
        .filter((c) => Object.hasOwn(ICONS, c.icon))
        .slice(0, 4)
        .map((c, i) => {
          const p = back((age - 120 - i * 80) / 180, 2.4);
          return (
            <div
              key={i}
              style={{
                display: "grid",
                placeItems: "center",
                width: 96,
                height: 96,
                borderRadius: 16,
                background: "#e11fd0",
                opacity: clamp(p),
                transform: `scale(${0.4 + 0.6 * p})`,
              }}
            >
              <ReelIcon name={c.icon} size={58} strokeWidth={1.8} />
            </div>
          );
        })}
    </div>
  );
}

function Contents({ plan, beat, cut, age }: PageProps & { age: number }) {
  const words = plan.transcript.words;
  const text = (i: number) => words[i]!.roman;
  const spoken = words
    .slice(beat.words.first, beat.words.last + 1)
    .map((w, i) => ({ index: beat.words.first + i, roman: w.roman }));
  const labels = cutawayText(beat, words, cut.graphic).slice(0, 3);
  const concept = beat.concepts[0];
  const focus = beat.emphasis ?? beat.words.last;
  const english = plan.transcript.language === "en";
  const size = (s: string, max: number) => fitSingleLine(s, "hand", 800, 512, max, 30, -0.015);
  // Keep whole words around the planned emphasis within the recipe's phrase budget.
  function phraseAround(limit: number, anchor = focus) {
    let first = 0;
    let last = spoken.length - 1;
    while (
      first < last &&
      spoken
        .slice(first, last + 1)
        .map((w) => w.roman)
        .join(" ").length > limit
    ) {
      if (anchor - spoken[first]!.index > spoken[last]!.index - anchor) first++;
      else last--;
    }
    return spoken.slice(first, last + 1);
  }
  switch (cut.graphic) {
    case "stat": {
      const span = beat.numbers[0]!.words;
      const phrase = phraseAround(22 + labels[0]!.length, span.first)
        .filter((w) => w.index < span.first || w.index > span.last)
        .map((w) => w.roman)
        .join(" ");
      const fontSize = fitSingleLine(labels[0]!, "hand", 800, 512, 150, 70, -0.04);
      // The cover picker can use any frame after the shared counter resolves.
      // Fit the lead-in and count into that window, even on sub-second pages.
      const deadline = statDeadlineMs(cut);
      const windowMs = deadline - cardLandingMs(cut);
      const lead = Math.min(100, windowMs * 0.25);
      const counterMs = cut.startMs + deadline * clamp((age - lead) / (windowMs - lead));
      return (
        <>
          <Label text={concept ? text(concept.word) : "Number"} />
          <div
            data-yellow-counter
            style={{
              fontSize,
              color: pink,
              letterSpacing: "-.04em",
              lineHeight: 1,
              marginBottom: 10,
            }}
          >
            <style>{`
            [data-yellow-counter] [data-cutaway="stat"], [data-yellow-counter] [data-stat-value] {
              all: unset !important;
              display: block !important;
            }
          `}</style>
            <CutawayView
              beat={beat}
              cutaway={cut}
              words={words}
              cutMs={counterMs}
              width={512}
              height={fontSize}
            />
          </div>
          <div style={{ fontSize: size(phrase, 44) }}>{phrase}</div>
        </>
      );
    }
    case "compare":
      return (
        <>
          <Label text="vs" />
          <div style={{ fontSize: size(labels.join(" vs "), 64) }}>
            {labels[0]} <span style={{ color: grey }}>vs</span>{" "}
            <b style={{ color: pink }}>{labels[1]}</b>
          </div>
        </>
      );
    case "tiles":
    case "list":
    case "flow":
      return (
        <>
          {beat.concepts.length > 0 && <Cells beat={beat} age={age} />}
          <Label text={text(focus)} />
          <div style={{ fontSize: size(labels.join(" → "), 52) }}>
            {labels.slice(0, -1).join(" → ")} → <b style={{ color: pink }}>{labels.at(-1)}</b>
          </div>
        </>
      );
    default: {
      const question = cut.graphic === "question";
      const verdict =
        !question && (beat.kinds.includes("verdict_yes") || beat.kinds.includes("verdict_no"));
      let label = concept ? text(concept.word) : null;
      if (question) label = english ? "The question" : "Sawaal";
      else if (verdict && !label) {
        label = english ? "Verdict" : beat.kinds.includes("verdict_yes") ? "Sach" : "Nahi";
      }
      const excerpt = phraseAround(question ? 30 : verdict ? 16 : 26);
      const phrase = excerpt.map((w) => w.roman).join(" ");
      // Break around the emphasis without reordering the speaker's words.
      const lineBreak = verdict && excerpt[0]?.index === focus ? focus + 1 : focus;
      return (
        <>
          {label && <Label text={label} />}
          <div
            style={{
              fontSize: fitSingleLine(phrase, "hand", 800, 980, question ? 60 : 64, 32, -0.015),
              textWrap: "balance",
            }}
          >
            {excerpt.map((w, i) => (
              <span key={i} style={{ color: w.index === focus ? pink : undefined }}>
                {i > 0 && (verdict && w.index === lineBreak ? <br /> : " ")}
                {w.roman}
              </span>
            ))}
            {question && !phrase.endsWith("?") ? "?" : null}
          </div>
        </>
      );
    }
  }
}

// Match the shared card's cover-safe deadline, including for sub-second pages.
function statDeadlineMs(cut: Cutaway) {
  const duration = cut.endMs - cut.startMs;
  return Math.max(1, Math.min(850, duration - Math.min(250, duration * 0.25)));
}

function cardLandingMs(cut: Cutaway) {
  const duration = cut.endMs - cut.startMs;
  if (cut.graphic === "stat") return Math.max(0, statDeadlineMs(cut) - 400);
  return Math.min(duration * 0.5, Math.max(700, Math.min(duration - 700, duration * 0.45)));
}

/** A planned page, with spoken olive type followed by a tilted dark card. */
export function YellowPage(props: PageProps) {
  const { plan, beat, cut, ms } = props;
  const elapsed = ms - cut.startMs;
  const words = plan.transcript.words;
  const landing = cardLandingMs(cut);
  const age = elapsed - landing;
  const early = words
    .slice(beat.words.first, beat.words.last + 1)
    .filter((w) => w.cutStartMs < cut.startMs + landing - 250)
    .slice(0, 2);
  const second = early[1];
  const next = second && ms >= second.cutStartMs - 30;
  const word = next ? second : (early[0] ?? words[beat.emphasis ?? beat.words.first]!);
  const title =
    word.roman === word.roman.toUpperCase()
      ? word.roman
      : word.roman.replace(/[.,?!]+$/u, "").toLowerCase();
  const tilt = cut.variant % 2 === 0 ? 2 : -2;
  const p = back(age / 340, 1.4);
  return (
    <div
      data-yellow-page={cut.graphic}
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: "#fdfcc8",
        backgroundImage:
          "linear-gradient(rgba(140,150,40,.13) 2px,transparent 2px),linear-gradient(90deg,rgba(140,150,40,.13) 2px,transparent 2px)",
        backgroundSize: "40px 40px",
        // Carry the page gently upward during long holds on a resolved card.
        backgroundPosition: `0 ${-Math.floor(elapsed * 0.03)}px`,
      }}
    >
      {age < 0 ? (
        <div
          style={{
            position: "absolute",
            left: 120,
            top: 600,
            width: 768,
            textAlign: "center",
            lineHeight: 1,
            letterSpacing: "-.035em",
            color: olive,
            fontSize: fitSingleLine(title, "hand", 800, 768, 210, 28, -0.035),
            ...swap(next ? ms - word.cutStartMs + 30 : elapsed),
          }}
        >
          {title}
        </div>
      ) : (
        <div
          data-yellow-card={cut.graphic}
          style={{
            position: "absolute",
            left: 210,
            top: 560,
            width: 600,
            boxSizing: "border-box",
            padding: "40px 44px",
            background: "#17171a",
            color: "white",
            borderRadius: 40,
            boxShadow: "14px 18px 0 rgba(60,60,20,.28)",
            letterSpacing: "-.015em",
            lineHeight: 1.12,
            overflowWrap: "anywhere",
            opacity: clamp(p),
            transform: `translateY(${120 * (1 - p)}px) rotate(${tilt * (3 * p - 2)}deg)`,
          }}
        >
          <Contents {...props} age={age} />
        </div>
      )}
    </div>
  );
}
