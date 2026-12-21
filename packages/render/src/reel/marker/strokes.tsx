import type { CSSProperties } from "react";
import { clamp, noise } from "../motion";

/** One pen movement as points in a 100 by 100 box. */
export type Pen = readonly (readonly [number, number])[];

/** Hand-drawn lines are redrawn eight times a second, like a flip book. */
export const boil = (ms: number) => Math.floor(ms / 125) % 3;

/** A loop that overshoots its own start, as a quick pen circle does. */
export function loopPen(seed: number): Pen {
  return Array.from({ length: 41 }, (_, i) => {
    const angle = -2.3 + (i / 40) * Math.PI * 2.22;
    const r = 46 + 1.6 * (noise(seed, i) - 0.5) + i * 0.06;
    return [50 + r * Math.cos(angle), 50 + r * Math.sin(angle)] as const;
  });
}

/** A wobbly straight line between two points. */
export function linePen(x1: number, y1: number, x2: number, y2: number, seed: number): Pen {
  return Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    const wobble = i % 8 ? 7 : 2;
    return [
      x1 + (x2 - x1) * t + wobble * (noise(seed, i) - 0.5),
      y1 + (y2 - y1) * t + wobble * (noise(seed, i + 9) - 0.5),
    ] as const;
  });
}

/** Two quick strokes, there and back, under a word. */
export function underlinePen(seed: number): Pen {
  const y = (i: number) => 25 + 25 * noise(seed, i);
  return [...linePen(2, y(1), 98, y(2), seed), ...linePen(98, y(2), 14, 84, seed + 7).slice(1)];
}

/** Joins points into an SVG path. */
export const penPath = (pen: Pen) =>
  `M${pen.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`;

/** Pen strokes written one after another as `progress` runs from 0 to 1. */
export function Stroke({
  pens,
  progress = 1,
  color,
  width,
  style,
}: {
  pens: readonly Pen[];
  progress?: number;
  color: string;
  width: number;
  style?: CSSProperties;
}) {
  // Points are revealed, not dashes: a dash pattern breaks up when the box is stretched.
  let left = Math.round(clamp(progress) * pens.reduce((n, pen) => n + pen.length, 0));
  const drawn = pens.flatMap((pen) => {
    const part = pen.slice(0, Math.max(0, left));
    left -= pen.length;
    return part.length > 1 ? [penPath(part)] : [];
  });
  if (!drawn.length) return null;
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{ position: "absolute", overflow: "visible", ...style }}
    >
      <path
        d={drawn.join("")}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
