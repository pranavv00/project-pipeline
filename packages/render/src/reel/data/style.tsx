import type { Beat, EditPlan } from "@studio/core";
import { fitSingleLine, reelFontCss } from "../fonts";

export const lime = "#b8ff46",
  grey = "#8a909c",
  white = "#f4f6f0",
  bg = "#0d0f12";
export const bold = reelFontCss("sans", 800),
  italic = reelFontCss("serifItalic", 400),
  mono = reelFontCss("mono", 500);

/** Place a stage element in 1080 × 1920 coordinates. */
export const position = (left: number, top: number) => ({
  position: "absolute" as const,
  left,
  top,
});

/** Clamp elapsed time to the animation interval. */
export const progress = (elapsed: number, duration: number) =>
  Math.min(1, Math.max(0, elapsed / duration));

/** Ease out with the indicated exponent. */
export const out = (elapsed: number, duration: number, power = 3) =>
  1 - (1 - progress(elapsed, duration)) ** power;

/** Ease past the target and settle back onto it. */
export const back = (elapsed: number, duration: number, s = 1.7) => {
  const t = progress(elapsed, duration) - 1;
  return 1 + (s + 1) * t ** 3 + s * t ** 2;
};

/** Lift type into view during its 180 ms fade. */
export const fade = (elapsed: number, dy = 16) => {
  const opacity = out(elapsed, 180, 4);
  return { opacity, transform: `translateY(${dy * (1 - opacity)}px)` };
};
export interface Panel {
  plan: EditPlan;
  beat: Beat;
  start: number;
  end: number;
  ms: number;
  accent: boolean;
}

/** A tag opens from its left edge, already open on the first frame. */
export function Tag({ text, accent, elapsed }: { text: string; accent: boolean; elapsed: number }) {
  if (!text) return null;
  const scale = back(elapsed - 50, 200, 1.6);
  return (
    <div
      style={{
        ...position(120, 410),
        ...mono,
        padding: "8px 18px 9px",
        borderRadius: 10,
        letterSpacing: ".12em",
        fontSize: fitSingleLine(text.toUpperCase(), "mono", 500, 720, 30, 28, 0.12),
        textTransform: "uppercase",
        color: bg,
        background: accent ? lime : white,
        opacity: scale,
        transformOrigin: "0 50%",
        transform: `scaleX(${0.4 + 0.6 * scale})`,
      }}
    >
      {text}
    </div>
  );
}
