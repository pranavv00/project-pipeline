import { wrap } from "../../layout/text";
import { fitSingleLine, reelFont, reelFontCss } from "../fonts";
import { ReelIcon } from "../icon";
import { box, cue, enter, fadePaper, ink, lime, progress, tile, type, type Panel } from "./motion";

// A planned item can be a whole phrase. Fit the tile vertically before shrinking to one line.
function tileSize(label: string, width: number, height: number) {
  const font = reelFont("sans", 800);
  for (let size = 66; size > 28; size -= 2) {
    const lines = wrap(label, font, size, width, -0.035);
    if (lines.length * size * type.lineHeight <= height && lines.join(" ") === label) return size;
  }
  return 28;
}

/** Reveal the plan’s list, comparison or process in spoken order. */
export function Chain(p: Panel & { mode: "compare" | "list" | "flow" }) {
  const { beat, mode, ms } = p;
  const vs = mode === "compare";
  const alt = p.variant === 1;
  const items =
    vs && beat.comparison
      ? [beat.comparison.left, beat.comparison.right]
      : beat.items.length
        ? beat.items
        : beat.concepts
            .filter((c) => c.name !== "person")
            .map((c) => ({
              words: { first: c.word, last: c.word },
              label: p.plan.transcript.words[c.word]!.roman,
            }));
  const shown = items.slice(0, 3);
  const size = vs ? 300 : shown.length === 2 ? 220 : 186;
  const xs = vs ? [130, 588] : shown.length === 2 ? [170, 690] : [130, 447, 764];
  const top = vs ? 392 : 356;
  let previous = p.start - 500;
  return (
    <>
      {shown.map(({ label, words }, i) => {
        const x = xs[i]!;
        const concept = beat.concepts.find((c) => c.word >= words.first && c.word <= words.last);
        let at = cue(p, words.first, -80);
        if (!i) at = Math.min(at, p.start + 220);
        else if (at <= previous + 300) at = Math.min(previous + 420, p.end - 500);
        previous = at;
        const last = i === shown.length - 1;
        const w = (xs[i + 1] ?? 0) - x - size - 20;
        const t = progress(ms - at - 220, 360);
        const draw = p.final ? 1 : t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3;
        const icon = !vs && concept;
        return (
          <div key={i}>
            <div
              style={{
                ...box(x, top, size, vs ? 156 : size),
                ...tile,
                ...type,
                background:
                  vs && i === 1
                    ? lime
                    : mode === "flow" && last && alt
                      ? fadePaper(true, p.final ? 200 : ms - at - 300)
                      : "#fff",
                ...enter(p, at),
              }}
            >
              {icon ? (
                <ReelIcon
                  name={icon.icon}
                  color={ink}
                  size={Math.floor(size * 0.62)}
                  strokeWidth={1.6}
                />
              ) : (
                <span
                  style={{
                    width: size - 32,
                    fontSize: tileSize(label, size - 32, vs ? 128 : size - 32),
                    overflowWrap: "anywhere",
                    textAlign: "center",
                  }}
                >
                  {label}
                </span>
              )}
            </div>
            {icon ? (
              <div
                style={{
                  ...box(x - 16, top + size + 18, size + 32),
                  ...reelFontCss("lead", 600),
                  fontSize: fitSingleLine(label, "lead", 600, size + 30, 36, 24),
                  textAlign: "center",
                  ...enter(p, at + 120, "blur"),
                }}
              >
                {label}
              </div>
            ) : null}
            {mode === "list" ? (
              <div
                style={{
                  ...box(x + size - 40, 330, 64, 64),
                  ...tile,
                  ...type,
                  fontSize: 34,
                  borderRadius: "50%",
                  background: lime,
                  ...enter(p, at + 160),
                }}
              >
                {i + 1}
              </div>
            ) : null}
            {!last &&
              (vs ? (
                <div
                  style={{
                    ...box(453, 414, 112, 112),
                    ...tile,
                    ...type,
                    fontSize: 46,
                    borderRadius: "50%",
                    background: lime,
                    ...enter(p, at + 250),
                  }}
                >
                  vs
                </div>
              ) : (
                <svg
                  width={w}
                  height={70}
                  style={{
                    ...box(x + size + 10, top + size / 2 - 35),
                    clipPath: "inset(0 " + (1 - draw) * 100 + "% 0 0)",
                  }}
                  fill="none"
                  stroke={ink}
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={"M6 35 H" + (w - 14)} strokeDasharray={alt ? "4 14" : undefined} />
                  <path d={"M" + (w - 30) + " 16 L" + (w - 6) + " 35 L" + (w - 30) + " 54"} />
                </svg>
              ))}
          </div>
        );
      })}
    </>
  );
}
