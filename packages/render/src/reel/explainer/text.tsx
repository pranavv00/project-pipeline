import { fitSingleLine, measureReelText } from "../fonts";
import { ReelIcon } from "../icon";
import {
  box,
  cue,
  enter,
  ink,
  lime,
  marker,
  paper,
  progress,
  tag,
  tile,
  type,
  type Panel,
} from "./motion";

// Use a contiguous window of the planned words. No salience or topic inference.
function phrase(p: Panel, limit: number, question = false) {
  const { beat, plan } = p;
  const all = plan.transcript.words;
  const title = p.start === 0 && !question ? plan.hook.title : null;
  const span = title ?? beat.words;
  const center =
    question && all[span.last]!.roman.endsWith("?")
      ? span.last
      : Math.max(span.first, Math.min(span.last, beat.emphasis ?? span.first));
  let lo = center,
    hi = center;
  let length = all[center]!.roman.length;
  while (true) {
    const before = length;
    if (hi < span.last && length + 1 + all[hi + 1]!.roman.length <= limit)
      length += 1 + all[++hi]!.roman.length;
    if (lo > span.first && length + 1 + all[lo - 1]!.roman.length <= limit)
      length += 1 + all[--lo]!.roman.length;
    if (length === before) break;
  }
  // The hook is already a planned phrase. Shortening it can drop a negation.
  if (title) {
    lo = title.first;
    hi = title.last;
  } else if (!question) {
    while (
      hi > center &&
      hi - lo >= 2 &&
      /^(?:a|an|the|but|and|or|were|was|is|are|with|of|to)$/iu.test(all[hi]!.roman)
    )
      hi--;
  }
  return all.slice(lo, hi + 1).map((w, i) => ({
    index: i + lo,
    text: question && lo + i === hi ? w.roman.replace(/[.!?,]*$/u, "?") : w.roman,
  }));
}

type Words = ReturnType<typeof phrase>;
const join = (words: Words) => words.map((w) => w.text).join(" ");

function marked(p: Panel, words: Words) {
  return words.map(({ text, index }, i) => (
    <span key={index}>
      {i ? " " : null}
      <span
        style={
          index === p.beat.emphasis
            ? marker(p.final ? 1 : progress(p.ms - cue(p, index, 40), 320, 4))
            : undefined
        }
      >
        {text}
      </span>
    </span>
  ));
}

/** Balance two measured lines, allowing a third for a long planned hook. */
export function Headline(p: Panel) {
  const concept = p.beat.concepts.find((c) => c.name !== "person");
  const right = p.variant === 1;
  const words = phrase(p, concept ? 22 : 24);
  const width = concept ? 430 : 740;
  const max = concept ? 92 : 118;
  const measure = (line: Words) => measureReelText(join(line), "sans", 800, max, -0.035);
  let lines = [words],
    longest = measure(words);
  if (join(words).length > 14 || longest > width) {
    for (let i = 1; i < words.length; i++) {
      const pair = [words.slice(0, i), words.slice(i)];
      const size = Math.max(...pair.map(measure));
      if (size < longest) {
        longest = size;
        lines = pair;
      }
    }
  }
  if (p.start === 0 && p.plan.hook.title && longest > width * 1.6) {
    for (let i = 1; i < words.length - 1; i++) {
      for (let j = i + 1; j < words.length; j++) {
        const rows = [words.slice(0, i), words.slice(i, j), words.slice(j)];
        const size = Math.max(...rows.map(measure));
        if (size < longest) {
          longest = size;
          lines = rows;
        }
      }
    }
  }
  const size = Math.min(
    lines.length === 3 ? 82 : max,
    Math.floor(((width - 14) * max) / Math.max(1, longest)),
  );
  const at = Math.min(p.start + 220, cue(p, words[0]!.index, -100));
  const x = right ? 640 : 150;
  const label = concept
    ? p.plan.transcript.words[concept.word]!.roman.replace(/[.,!?]+$/u, "")
    : "";
  return (
    <>
      {concept ? (
        <>
          <div
            style={{ ...box(x, 350, 236, 236), ...tile, ...enter(p, cue(p, concept.word, -80)) }}
          >
            <ReelIcon name={concept.icon} size={150} color={ink} strokeWidth={1.6} />
          </div>
          <div
            style={{
              ...box(x - 30, 612, 296),
              textAlign: "center",
              ...enter(p, cue(p, concept.word, -80) + 120, "blur"),
            }}
          >
            <span
              style={{
                ...tag,
                fontSize: fitSingleLine(label.toUpperCase(), "mono", 500, 252, 28, 18, 0.06),
              }}
            >
              {label}
            </span>
          </div>
        </>
      ) : null}
      <div
        style={{
          ...box(
            concept ? (right ? 130 : 440) : 120,
            (concept ? 468 : 510) - lines.length * size * 0.53,
            concept ? 430 : 768,
          ),
          ...type,
          textAlign: concept || right ? "left" : "center",
          whiteSpace: "nowrap",
          fontSize: size,
          ...enter(p, at, concept ? "blur" : "headline"),
        }}
      >
        {lines.map((line) => (
          <div key={line[0]!.index}>{marked(p, line)}</div>
        ))}
      </div>
    </>
  );
}

/** Spoken question on a note, then the thinking prompt and staggered dots. */
export function Question(p: Panel) {
  const en = p.plan.transcript.language === "en";
  const words = phrase(p, 30, true);
  const size = fitSingleLine(join(words), "sans", 800, 598, 64, 26, -0.03);
  const at = Math.min(p.start + 220, cue(p, words[0]!.index, -100));
  const think = Math.min(p.start + (p.end - p.start) * 0.45, p.end - 550);
  return (
    <>
      <div
        style={{ ...box(120, 300, 768), textAlign: "center", ...enter(p, p.start + 50, "blur") }}
      >
        <span style={{ ...tag, background: ink, color: paper }}>
          {en ? "The question" : "Ek sawaal"}
        </span>
      </div>
      <div
        style={{
          ...box(180, 368, 700, 156),
          ...tile,
          ...type,
          fontSize: size,
          letterSpacing: "-0.03em",
          whiteSpace: "nowrap",
          paddingLeft: 36,
          ...enter(p, at, "rise"),
        }}
      >
        <span>{marked(p, words)}</span>
      </div>
      <div
        style={{
          ...box(120, 330, 112, 112),
          ...tile,
          ...type,
          background: lime,
          borderRadius: "50%",
          fontSize: 70,
          ...enter(p, at + 120),
        }}
      >
        ?
      </div>
      <div style={enter(p, think, "blur")}>
        <div style={{ ...box(384, 576, 92, 92), ...tile, borderRadius: 22 }}>
          <ReelIcon name="brain" size={58} color={ink} strokeWidth={1.8} />
        </div>
        {[0, 1, 2].map((i) => {
          const t = think + 300 + i * 100;
          const dt = p.ms - t;
          const phase = dt % 500;
          const y =
            !p.final && t < p.end - 900 && dt > 0 && dt < 1000
              ? progress(Math.min(phase, 410 - phase), 160, 3)
              : 0;
          return (
            <div
              key={i}
              style={{
                ...box(506 + i * 36, 612 - y * 14, 20, 20),
                borderRadius: "50%",
                background: ink,
              }}
            />
          );
        })}
        <div style={{ ...box(620, 602), ...tag }}>{en ? "think…" : "socho…"}</div>
      </div>
    </>
  );
}
