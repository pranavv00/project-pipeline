import type { CSSProperties, ReactNode } from "react";
import type { TranscriptWord } from "@studio/core";
import { fitSingleLine, reelFontCss } from "../fonts";
import { ReelIcon } from "../icon";

export const navy = "#1f3a6e",
  cream = "#fbf8f0",
  red = "#b5382a";
export const colors = ["#f3c94f", "#f0b9a8", "#bfe3c6", "#a9c9e6", navy];
export const absolute = { position: "absolute" } as const;
// Playfair Display 800 -> Newsreader 600, Instrument Serif -> Newsreader 400.
export const serif = {
  ...reelFontCss("serifItalic", 400),
  fontStyle: "normal",
  lineHeight: 1.1,
  whiteSpace: "nowrap",
} as const;
export const hero = {
  ...serif,
  ...reelFontCss("serifItalic", 600),
  fontStyle: "normal",
  lineHeight: 1,
  letterSpacing: "-.02em",
  color: navy,
  transformOrigin: "20% 80%",
} as const;
export const strip = {
  ...absolute,
  ...serif,
  padding: "6px 20px 9px",
  color: "#1c1a17",
  background: cream,
  boxShadow: "2px 3px 0 rgba(60,44,20,.22)",
  transformOrigin: "0% 50%",
} as const;

// Frame-derived equivalents of the kit's GSAP curves. https://www.remotion.dev/docs/animating-properties
/** Elapsed fraction of a tween in cut milliseconds. */
export function progress(elapsed: number, duration: number) {
  return Math.max(0, Math.min(1, elapsed / duration));
}
/** Back-out easing with the recipe's per-piece overshoot. */
export function back(t: number, s: number) {
  return 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
}
/** Symmetric cubic wipe used by the route and arrow. */
export function wipe(t: number) {
  return t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3;
}
/** Drop the display word onto the sheet. */
export function land(elapsed: number) {
  const t = back(progress(elapsed, 300), 1.5);
  return { opacity: t, transform: `translateY(${-70 * (1 - t)}px) scale(${1 + 0.14 * (1 - t)})` };
}

const backgrounds = {
  sky: "linear-gradient(#9fc4e4,#cfe1ec)",
  sepia: "linear-gradient(#e7cfa0,#efdcb6)",
  blush: "linear-gradient(#f1c9bb,#f6e2d6)",
  mint: "linear-gradient(#bfe0cf,#e2efe4)",
  graph:
    "linear-gradient(#1f3a6e21 2px,transparent 2px),linear-gradient(90deg,#1f3a6e21 2px,transparent 2px),#f4eedf",
};
function torn(seed: number, lift: number) {
  const frac = (v: number) => v - Math.floor(v);
  const bottom = Array.from({ length: 47 }, (_, i) => {
    const n = frac(Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453);
    const m = frac(Math.sin(i * 3.17 + seed * 11.7) * 1375.31);
    return `${100 - (i * 100) / 46}% ${100 - lift - 2.4 * n - 1.1 * m}%`;
  });
  return `polygon(0 0,100% 0,${bottom.join(",")})`;
}
/** Two aligned ragged edges expose a sliver of white paper. */
export function Paper({ seed, face }: { seed: number; face: keyof typeof backgrounds }) {
  return (
    <>
      <div
        style={{
          ...absolute,
          inset: 0,
          top: 1,
          height: 789,
          background: "#fdfbf5",
          clipPath: torn(seed, 0),
        }}
      />
      <div
        data-paper={face}
        style={{
          ...absolute,
          inset: 0,
          background: backgrounds[face],
          backgroundSize: face === "graph" ? "54px 54px" : undefined,
          clipPath: torn(seed, 1.6),
        }}
      />
    </>
  );
}
/** Cotton cutouts drifting at different speeds. */
export function Clouds({ t, right }: { t: number; right: boolean }) {
  return [46, -34].map((dx, i) => (
    <div
      key={dx}
      style={{ ...absolute, left: (right === (i === 0) ? 610 : 40) + dx * t, top: 560 + i * 40 }}
    >
      {(
        [
          [0, 34, 130, 62],
          [58, 0, 124, 96],
          [128, 30, 122, 66],
        ] as const
      ).map(([left, top, width, height]) => (
        <i
          key={left}
          style={{
            ...absolute,
            left,
            top,
            width,
            height,
            borderRadius: "50%",
            background: "#fffdf8",
            boxShadow: "0 6px 0 rgba(60,44,20,.12)",
          }}
        />
      ))}
    </div>
  ));
}
/** Tape over a paper or photo edge. */
export function Tape({
  left,
  top,
  angle,
  t = 1,
}: {
  left: number;
  top: number;
  angle: number;
  t?: number;
}) {
  return (
    <div
      style={{
        ...absolute,
        left,
        top,
        width: 150,
        height: 46,
        background: "rgba(236,207,120,.82)",
        boxShadow: "0 2px 3px rgba(60,44,20,.18)",
        opacity: t,
        transform: `rotate(${angle}deg) scale(${1 + 0.6 * (1 - t)})`,
      }}
    />
  );
}
/** White-bordered sticker, popping in from half scale. */
export function Sticker({
  left,
  top = 40,
  size = 220,
  bg,
  angle,
  elapsed,
  square,
  icon,
  children,
}: {
  left: number;
  top?: number;
  size?: number;
  bg: string;
  angle: number;
  elapsed: number;
  square?: boolean;
  icon?: string;
  children?: ReactNode;
}) {
  const t = back(progress(elapsed, 340), 1.7);
  return (
    <div
      style={{
        ...absolute,
        left,
        top,
        width: size,
        height: size,
        boxSizing: "border-box",
        borderRadius: square ? 34 : "50%",
        background: bg,
        border: "12px solid " + cream,
        boxShadow: "4px 8px 0 rgba(60,44,20,.2)",
        display: "grid",
        placeItems: "center",
        opacity: t,
        transform: `rotate(${angle - 14 * (1 - t)}deg) scale(${0.5 + 0.5 * t})`,
      }}
    >
      {icon ? (
        <ReelIcon
          name={icon}
          size={size === 240 ? 140 : 130}
          color={bg === navy || bg === red ? cream : "#1c1a17"}
        />
      ) : (
        children
      )}
    </div>
  );
}
/** Keep contiguous words nearest the display word. */
export function clip(words: TranscriptWord[], limit = 24, tail = false, count = 4) {
  const result: TranscriptWord[] = [];
  for (const w of tail ? [...words].reverse() : words) {
    if (result.length >= count || [...result, w].map((x) => x.roman).join(" ").length > limit)
      break;
    result.push(w);
  }
  return tail ? result.reverse() : result;
}
/** Unfold a cream label, lighting the remaining words on their onsets. */
export function Label({
  words,
  now,
  earliest,
  left,
  top,
  angle = -2,
  size = 50,
  maxWidth = 900 - left,
}: {
  words: TranscriptWord[];
  now: number;
  earliest: number;
  left: number;
  top: number;
  angle?: number;
  size?: number;
  maxWidth?: number;
}) {
  if (!words.length) return null;
  const t = back(progress(now - Math.max(earliest, words[0]!.cutStartMs) + 40, 200), 1.6);
  const fontSize = fitSingleLine(
    words.map((w) => w.roman).join(" "),
    "serifItalic",
    400,
    maxWidth - 40,
    size,
    24,
  );
  const style: CSSProperties = {
    ...strip,
    left,
    top,
    fontSize,
    opacity: t,
    transform: `rotate(${angle}deg) scaleX(${0.3 + 0.7 * t})`,
  };
  return (
    <div style={style}>
      {words.map((w, i) => (
        <span
          key={i}
          style={{ opacity: i ? 1 - 0.78 * (1 - progress(now - w.cutStartMs + 20, 100)) ** 3 : 1 }}
        >
          {i ? " " : ""}
          {w.roman}
        </span>
      ))}
    </div>
  );
}
