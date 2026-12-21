import { countUp } from "../../remotion/motion";
import { counterProgressAtMs, cutawayText, CutawayView } from "../cutaways";
import { fitSingleLine, reelFontCss } from "../fonts";
import { ReelIcon } from "../icon";
import {
  box,
  cue,
  enter,
  fadePaper,
  ink,
  lime,
  paper,
  progress,
  tag,
  tile,
  type,
  type Panel,
} from "./motion";
import { Chain } from "./chain";
import { Headline, Question } from "./text";

function Stat(p: Panel) {
  const { beat, plan, ms, card } = p;
  // A long sentence can contain another figure after the scheduled stat has finished.
  const number =
    beat.numbers.findLast((n) => plan.transcript.words[n.words.first]!.cutStartMs <= ms) ??
    beat.numbers[0]!;
  const display = number.display;
  const [head, ...unit] = display.split(" ");
  const concept =
    beat.concepts.find((c) => c.word >= number.words.first && c.word <= number.words.last) ??
    beat.concepts.find((c) => c.name !== "person");
  const label =
    unit.join(" ") ||
    (concept && concept.word !== number.words.first
      ? plan.transcript.words[concept.word]!.roman
      : "");
  const pct = number.unit === "%" || /\s*(%|percent)$/iu.test(display);
  const size = fitSingleLine(head!, "sans", 800, concept ? 500 : 720, 230, 32, -0.045);
  // Covers use the shared card clock. A beat without a stat cutaway has no such guard.
  const at =
    number !== beat.numbers[0]
      ? plan.transcript.words[number.words.first]!.cutStartMs
      : card
        ? Math.min(cue(p, number.words.first), card.startMs + 800)
        : p.start;
  const settled = !card || p.final || counterProgressAtMs(card.startMs, card.endMs, ms) === 1;
  const amount = settled ? 1 : progress(ms - at + 700, 700, 3);
  const pulse = p.final ? 0 : progress(120 - Math.abs(ms - at - 120), 120, 5);
  const fill =
    Math.max(0, Math.min(1, number.value / 100)) * (settled ? 1 : progress(ms - at + 600, 800, 3));
  return (
    <>
      <div
        style={{
          ...box(130, pct ? 318 : 330),
          ...type,
          lineHeight: 1,
          fontSize: size,
          letterSpacing: "-0.045em",
          fontVariantNumeric: "tabular-nums",
          ...enter(p, at - 700, "rise"),
        }}
      >
        <div
          data-stat-value={countUp(display, amount)}
          style={{ transform: "scale(" + (1 + 0.1 * pulse) + ")" }}
        >
          {countUp(head!, amount)}
        </div>
      </div>
      {label ? (
        <div
          style={{
            ...box(136, 344 + Math.floor(size * 1.04)),
            ...tag,
            fontSize: fitSingleLine(label.toUpperCase(), "mono", 500, 420, 34, 22, 0.06),
            ...enter(p, at + 50, "blur"),
          }}
        >
          {label}
        </div>
      ) : null}
      {pct ? (
        <div
          style={{
            ...box(130, 640, 720, 30),
            ...tile,
            borderRadius: 15,
            boxShadow: "none",
            overflow: "hidden",
            ...enter(p, at - 700, "blur"),
          }}
        >
          <div
            style={{
              width: "100%",
              height: "100%",
              background: lime,
              transformOrigin: "left",
              transform: "scaleX(" + fill + ")",
            }}
          />
        </div>
      ) : null}
      {concept ? (
        <div
          style={{ ...box(660, 340, 220, 220), ...tile, ...enter(p, cue(p, concept.word, -100)) }}
        >
          <ReelIcon name={concept.icon} size={140} color={ink} strokeWidth={1.6} />
        </div>
      ) : null}
    </>
  );
}

function Verdict(p: Panel & { yes: boolean }) {
  const { yes, beat, plan, ms } = p;
  const c = beat.concepts[0];
  const x = p.variant === 1 ? 250 : 190;
  const word = cutawayText(beat, plan.transcript.words, "stamp")[0]!;
  const at = cue(p, beat.emphasis ?? beat.words.last);
  const stamp = p.final ? 1 : progress(ms - at, 140) ** 5;
  const red = "#e5484d";
  const words = plan.transcript.words;
  const focus = beat.emphasis ?? beat.words.last;
  const subject = c
    ? words[c.word]!.roman
    : words
        .slice(focus + 1, beat.words.last + 1)
        .filter(
          (w) =>
            w.cutStartMs <= words[focus]!.cutStartMs + 1600 &&
            !/^(?:even|a|the|of|is|to|and|but)$/iu.test(w.roman),
        )
        .slice(0, 2)
        .map((w) => w.roman)
        .join(" ") || word;
  const pulse = p.final ? 0 : progress(120 - Math.abs(ms - at - 120), 120, 3);
  const shake = p.final ? 0 : Math.max(0, Math.min(160, ms - at - 140));
  return (
    <div
      style={{
        transform: yes
          ? undefined
          : "translateX(" + 9 * (1 - Math.abs((shake % 80) - 40) / 40) + "px)",
      }}
    >
      <div
        style={{
          ...box(x, 350, 250, 250),
          ...tile,
          ...type,
          background: fadePaper(yes, p.final ? 200 : ms - at),
          scale: yes ? 1 + 0.08 * pulse : 1,
          ...enter(p, p.start + 50),
        }}
      >
        {c ? (
          <ReelIcon name={c.icon} size={150} color={ink} strokeWidth={1.6} />
        ) : (
          <span
            style={{
              width: 210,
              textAlign: "center",
              overflowWrap: "anywhere",
              fontSize: Math.min(
                ...subject.split(" ").map((w) => fitSingleLine(w, "sans", 800, 210, 60, 28)),
              ),
            }}
          >
            {subject}
          </span>
        )}
      </div>
      {c ? (
        <div
          style={{
            ...box(x - 20, 622, 290),
            ...reelFontCss("lead", 600),
            fontSize: 34,
            textAlign: "center",
            ...enter(p, p.start + 200, "blur"),
          }}
        >
          {subject}
        </div>
      ) : null}
      <div
        style={{
          ...box(x + 210, 322, 64, 64),
          ...tile,
          background: yes ? lime : red,
          borderRadius: "50%",
          ...enter(p, at + (yes ? 100 : 80)),
        }}
      >
        <ReelIcon
          name={yes ? "check" : "cross"}
          size={36}
          color={yes ? ink : "#fff"}
          strokeWidth={4}
        />
      </div>
      <div
        style={
          yes
            ? {
                ...box(x + 330, 440),
                ...tag,
                fontSize: fitSingleLine(word, "mono", 500, 300, 60, 26),
                ...enter(p, at + 50),
              }
            : {
                ...box(x + 340, 430),
                ...type,
                background: paper,
                border: "6px solid " + red,
                color: "#d23a40",
                borderRadius: 12,
                padding: "4px 20px 2px",
                fontSize: fitSingleLine(word, "sans", 800, 300, 84, 24),
                opacity: stamp,
                transform:
                  "scale(" + (2.1 - 1.1 * stamp) + ") rotate(" + (-18 + 9 * stamp) + "deg)",
              }
        }
      >
        {word}
      </div>
    </div>
  );
}

/** Scheduled graphics take precedence over the sentence's leading kind. */
export function Diagram(p: Panel) {
  const { beat, card, plan } = p;
  const kind = card?.graphic ?? beat.kinds[0];
  switch (kind) {
    case "number":
    case "stat":
      return <Stat {...p} />;
    case "big_type":
      return <Headline {...p} />;
    case "question":
      return <Question {...p} />;
    case "tiles":
    case "list":
      return <Chain {...p} mode="list" />;
    case "compare":
      return <Chain {...p} mode="compare" />;
    case "flow":
    case "process":
      return <Chain {...p} mode="flow" />;
    case "verdict_yes":
    case "verdict_no":
      return <Verdict {...p} yes={kind === "verdict_yes"} />;
    case "accent":
    case "stamp":
      if (beat.kinds.includes("verdict_yes") || beat.kinds.includes("verdict_no"))
        return <Verdict {...p} yes={beat.kinds.includes("verdict_yes")} />;
      if (card)
        return (
          <div style={{ ...box(120, 294, 768, 400), overflow: "hidden", borderRadius: 30 }}>
            <div
              style={{
                ...box(0, kind === "accent" ? -790 : -340, 1080, 1920),
                transformOrigin: "top left",
                transform: "scale(0.71)",
              }}
            >
              <CutawayView
                beat={beat}
                words={plan.transcript.words}
                cutaway={card}
                cutMs={p.ms}
                width={1080}
                height={1920}
              />
            </div>
          </div>
        );
  }
  return beat.concepts.filter((c) => c.name !== "person").length >= 2 ? (
    <Chain {...p} mode="flow" />
  ) : (
    <Headline {...p} />
  );
}
