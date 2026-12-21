import type { CSSProperties } from "react";
import type { Beat, Cutaway, EditPlan } from "@studio/core";
import { reelFontCss } from "../fonts";

export interface Panel {
  beat: Beat;
  plan: EditPlan;
  card: Cutaway | null;
  variant: number;
  start: number;
  end: number;
  ms: number;
  final: boolean;
}

export const ink = "#141414";
export const lime = "#d8f23c";
export const paper = "#f2f0e8";
export const type = { ...reelFontCss("sans", 800), letterSpacing: "-0.035em", lineHeight: 1.06 };
export const tag: CSSProperties = {
  ...reelFontCss("mono", 500),
  background: lime,
  fontSize: 28,
  letterSpacing: "0.06em",
  padding: "6px 16px 5px",
  borderRadius: 9,
  textTransform: "uppercase",
  lineHeight: 1.2,
  whiteSpace: "nowrap",
};
export const tile: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "#fff",
  border: "4px solid " + ink,
  borderRadius: 30,
  boxShadow: "0 7px 0 rgba(20,20,20,.1)",
  boxSizing: "border-box",
};

/** Position on the kit's 1080 × 1920 canvas. */
export function box(left: number, top: number, width?: number, height?: number): CSSProperties {
  return { position: "absolute", left, top, width, height };
}

/** Normalised progress driven solely by the composition frame. */
export function progress(elapsed: number, duration: number, power = 1) {
  return 1 - (1 - Math.min(1, Math.max(0, elapsed / duration))) ** power;
}

/** Leave enough time for a late spoken trigger to finish its animation. */
export function cue(p: Panel, index: number, offset = 0) {
  return Math.max(
    p.start,
    Math.min(
      p.end - 550,
      Math.max(p.start + 20, p.plan.transcript.words[index]!.cutStartMs + offset),
    ),
  );
}

/** Frame-based equivalents of the kit's back, expo and power entrances.
 * https://www.remotion.dev/docs/animating-properties */
export function enter(
  p: Panel,
  at: number,
  kind: "pop" | "rise" | "blur" | "headline" = "pop",
): CSSProperties {
  if (p.final || (p.start === 0 && (at < 450 || p.end < 2200))) return {};
  const elapsed = p.ms - at;
  if (kind === "pop") {
    const t = progress(elapsed, 340) - 1;
    const back = 1 + 2.5 * t ** 3 + 1.5 * t ** 2;
    return { opacity: Math.min(1, back), transform: "scale(" + (0.72 + 0.28 * back) + ")" };
  }
  if (kind === "rise") {
    const t = progress(elapsed, 400);
    const left = t === 1 ? 0 : 2 ** (-10 * t);
    return { opacity: 1 - left, transform: "translateY(" + 46 * left + "px)" };
  }
  const t = progress(elapsed, kind === "blur" ? 220 : 320, 4);
  return {
    opacity: t,
    filter: t < 1 ? "blur(" + 10 * (1 - t) + "px)" : undefined,
    transform: kind === "headline" ? "scale(" + (0.86 + 0.14 * t) + ")" : undefined,
  };
}

/** Left-to-right lime highlighter, narrower than the line height. */
export function marker(amount: number, caption = false): CSSProperties {
  return {
    backgroundImage: "linear-gradient(" + lime + "," + lime + ")",
    backgroundRepeat: "no-repeat",
    backgroundPosition: caption ? "0 60%" : "0 62%",
    backgroundSize: amount * 100 + (caption ? "% 80%" : "% 78%"),
    padding: "0 10px",
    margin: caption ? "0 -1px" : "0 -4px",
    borderRadius: 6,
  };
}

/** Wash a white tile lime or grey over 200 ms. */
export function fadePaper(positive: boolean, elapsed: number) {
  const t = progress(elapsed, 200, 2);
  if (t === 1) return positive ? lime : "#e9e6dc";
  const rgb = positive ? [216, 242, 60] : [233, 230, 220];
  return "rgb(" + rgb.map((c) => Math.round(255 + (c - 255) * t)).join(",") + ")";
}
