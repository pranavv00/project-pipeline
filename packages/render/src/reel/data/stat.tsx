import type { Beat, EditPlan, SpokenNumber } from "@studio/core";
import { counterProgressAtMs } from "../cutaways";
import { countUp } from "../../remotion/motion";
import { fitSingleLine, measureReelText, reelFontCss } from "../fonts";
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
  progress,
  Tag,
  white,
  type Panel,
} from "./style";

const percent = (n: SpokenNumber) => n.unit === "%" || n.unit === "percent";
const multiplier = (n: SpokenNumber) => n.unit === "times" || n.unit === "x";

/** Give each spoken figure its own counter, including multiple figures in one sentence. */
export function statWindows(plan: EditPlan, starts: number[]) {
  const duration = plan.cut.cutDurationMs;
  const words = plan.transcript.words;
  // Mirror the reviewer's midpoint and its adjustment for still-running stat cards.
  const covers = starts.map((start, i) => {
    let at = Math.round((start + (starts[i + 1] ?? duration)) / 2);
    for (const c of plan.cutaways) {
      if (
        c.graphic === "stat" &&
        at >= c.startMs &&
        at < c.endMs &&
        counterProgressAtMs(c.startMs, c.endMs, at) < 1
      )
        at = c.startMs + 850;
    }
    return Math.min(at, duration - 34);
  });
  return plan.beats.flatMap((beat, i) => {
    if (
      beat.kinds[0] !== "number" &&
      !plan.cutaways.some((c) => c.beat === beat.id && c.graphic === "stat")
    )
      return [];
    const numbers = [...beat.numbers].sort((a, b) => a.words.first - b.words.first);
    const onsets = numbers.map((n) => words[n.words.first]!.cutStartMs);
    const boundaries = onsets.map((t, j) =>
      j === 0 ? starts[i]! : Math.max(t - 780, (onsets[j - 1]! + t) / 2),
    );
    return numbers.map((n, j) => {
      const start = boundaries[j]!;
      const end = boundaries[j + 1] ?? starts[i + 1] ?? duration;
      let hit = Math.min(onsets[j]!, end - 500);
      for (const at of covers) {
        // FFmpeg seeks to the first frame at or after the requested time.
        if (at + 34 >= Math.max(start, hit - 780) && at < end && at < hit) {
          hit = at - 34;
        }
      }
      return { beat, n, start, end, hit: Math.max(start, hit) };
    });
  });
}

function tag(plan: EditPlan, beat: Beat, n: SpokenNumber) {
  const words = plan.transcript.words;
  const distance = (index: number) =>
    Math.abs(words[index]!.cutStartMs - words[n.words.first]!.cutStartMs);
  const near = beat.concepts
    .filter(
      (c) =>
        (c.word < n.words.first || c.word > n.words.last) &&
        !["calendar", "time", "person"].includes(c.name) &&
        distance(c.word) <= 1500,
    )
    .sort((a, b) => distance(a.word) - distance(b.word))[0];
  return near ? words[near.word]!.roman.slice(0, 18) : "";
}

function Chart({
  n,
  prior,
  top,
  time,
}: {
  n: SpokenNumber;
  prior?: SpokenNumber;
  top: number;
  time: number;
}) {
  if (n.value < 0) return null;
  if (percent(n) && n.value <= 100) {
    if (n.value % 10 === 0)
      return (
        <div style={{ ...position(120, top), ...fade(time + 600), display: "flex", gap: 14 }}>
          {Array.from({ length: 10 }, (_, i) => {
            const fill = i < n.value / 10 ? out(time + 600 - i * 70, 80) : 0;
            return (
              <div
                key={i}
                style={{
                  width: 62,
                  height: 62,
                  borderRadius: 12,
                  background: "rgba(255,255,255,.12)",
                }}
              >
                <div
                  style={{
                    width: "100%",
                    height: "100%",
                    borderRadius: 12,
                    background: lime,
                    opacity: fill,
                  }}
                />
              </div>
            );
          })}
        </div>
      );
    return (
      <div
        style={{
          ...position(120, top),
          width: 760,
          height: 48,
          borderRadius: 12,
          background: "rgba(255,255,255,.1)",
        }}
      >
        <div
          style={{
            width: ((760 * n.value) / 100) * out(time + 750, 750),
            height: 48,
            borderRadius: 12,
            background: lime,
          }}
        />
      </div>
    );
  }
  const base = multiplier(n) ? { value: 1, display: "1x" } : prior;
  if (!base || base.value < 0 || Math.max(base.value, n.value) === 0) return null;
  return (
    <>
      {[base, n].map((row, i) => {
        const width = (560 * row.value) / Math.max(base.value, n.value);
        const elapsed = time + 500 - i * 250;
        const color = i ? lime : grey;
        return (
          <div key={i} style={{ ...position(120, top + i * 56), color }}>
            <div
              style={{
                width,
                height: 42,
                borderRadius: 12,
                background: color,
                transformOrigin: "left",
                transform: `scaleX(${elapsed >= 500 ? 1 : 1 - 2 ** (-10 * progress(elapsed, 500))})`,
              }}
            />
            <div
              style={{
                ...position(width + 20, 4),
                ...mono,
                ...fade(elapsed - 350),
                fontSize: fitSingleLine(row.display, "mono", 500, 780 - width, 28, 18, 0.08),
                letterSpacing: ".08em",
                whiteSpace: "nowrap",
              }}
            >
              {row.display}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Count into the spoken onset, settling before the workflow samples the beat midpoint. */
export function Stat({
  plan,
  beat,
  start,
  end,
  n,
  hit,
  ms,
  accent,
  previous,
  headline,
}: Panel & { n: SpokenNumber; hit: number; previous: SpokenNumber[]; headline: boolean }) {
  const words = plan.transcript.words;
  const time = ms - hit;
  // Count displayed digits. A plan may encode "40 lakh" with value 4,000,000.
  const numeric = /^(\D*\d\S*)(?:\s+(.+))?$/u.exec(n.display);
  const head = numeric?.[1] ?? n.display;
  const unit = numeric?.[2] ?? "";
  const fraction = out(time + 750, 750);
  // Spell out the settled value as planned even when the ramp uses digits.
  const digits = String(n.value);
  const numericRamp = !numeric && !/e/i.test(digits);
  const counter = numericRamp && fraction < 1 ? digits : head;
  const shown = countUp(counter, fraction);
  const advance =
    Math.max(
      measureReelText(head, "sans", 800, 100, -0.045),
      numericRamp ? measureReelText(digits, "sans", 800, 100, -0.045) : 0,
    ) + (unit ? measureReelText(" " + unit, "sans", 800, 42, -0.03) : 0);
  const size = Math.min(260, Math.floor(60000 / advance));
  const width = (advance * size) / 100;
  const desc = beat.emphasis !== null && beat.emphasis > n.words.last ? words[beat.emphasis] : null;
  const left = width + 180;
  // Unitless mentions (e.g. a model version and a headcount) need not be comparable.
  const prior = n.unit
    ? previous.findLast((p) => p.unit === n.unit && p.value !== n.value)
    : undefined;
  const enter = back(time + 780, 220);
  const pop = headline ? 0.1 * out(120 - Math.abs(time - 140), 120, 5) : 0;
  return (
    <>
      <Tag
        text={tag(plan, beat, n)}
        accent={headline || accent}
        elapsed={start === 0 ? 300 : ms - start}
      />
      <div
        data-stat-value={[shown, unit].filter(Boolean).join(" ")}
        data-stat-progress={fraction.toFixed(3)}
        style={{
          ...position(110, 468),
          ...bold,
          letterSpacing: "-.045em",
          fontSize: size,
          lineHeight: 1,
          fontVariantNumeric: "tabular-nums",
          whiteSpace: "nowrap",
          color: headline || accent ? lime : white,
          opacity: enter,
          transformOrigin: "0 80%",
          transform: `translateY(${30 * (1 - enter)}px) scale(${1.2 - 0.2 * enter + pop})`,
        }}
      >
        {shown}
        {unit && <span style={{ fontSize: ".42em", letterSpacing: "-.03em" }}> {unit}</span>}
      </div>
      {desc && width < 600 && (
        <div
          style={{
            ...position(left, 468 + size * 0.38),
            ...italic,
            ...fade(ms - Math.min(desc.cutStartMs, end - 500)),
            fontSize: fitSingleLine(desc.roman, "serifItalic", 400, 888 - left, 69, 28),
          }}
        >
          {desc.roman}
        </div>
      )}
      <Chart n={n} prior={prior} top={488 + size} time={time} />
    </>
  );
}

/** Reuse three fixed slots in completion order, retaining the exact display strings. */
export function Chips({
  plan,
  ms,
  finished,
}: {
  plan: EditPlan;
  ms: number;
  finished: { beat: Beat; n: SpokenNumber; end: number }[];
}) {
  return (
    <>
      {finished.slice(-3).map(({ beat, n, end }, i) => {
        const slot = (Math.max(0, finished.length - 3) + i) % 3;
        const t = out(ms - end, 340, 4);
        const label = tag(plan, beat, n).toUpperCase().slice(0, 14);
        return (
          <div
            key={beat.id + "-" + end}
            style={{
              ...position(120 + slot * 260, 300),
              padding: "8px 18px 10px",
              borderRadius: 16,
              border: "3px solid rgba(255,255,255,.22)",
              background: "rgba(255,255,255,.06)",
              lineHeight: 1.1,
              whiteSpace: "nowrap",
            }}
          >
            <div
              style={{
                ...reelFontCss("lead", 700),
                fontSize: fitSingleLine(n.display, "lead", 700, 208, 34, 14),
                opacity: t,
                transform: `translateY(${120 * (1 - t)}px) scale(${1.6 - 0.6 * t})`,
              }}
            >
              {label && (
                <div
                  style={{
                    ...mono,
                    color: grey,
                    letterSpacing: ".1em",
                    marginBottom: 2,
                    fontSize: fitSingleLine(label, "mono", 500, 208, 28, 18, 0.1),
                  }}
                >
                  {label}
                </div>
              )}
              {n.display}
            </div>
          </div>
        );
      })}
    </>
  );
}
