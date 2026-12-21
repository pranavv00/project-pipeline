import type { EditPlan } from "@studio/core";
import { measureReelText, reelFontCss } from "../fonts";
import { frameToCutMs, type PixelRect } from "../footage";
import { FootageLayer } from "../footage-layer";
import type { LookRenderProps } from "../minimal";
import { back, clamp, easeOut, isLastFrame } from "../motion";
import { kineticPages, type Page, type Row } from "./pages";

/** Flat poster colours: paper, then ink. Every pair is above 6:1 contrast. */
const PALETTES = [
  ["#d6ff3f", "#0b0b0b"],
  ["#ff5a36", "#0b0b0b"],
  ["#1d2bd8", "#ffffff"],
  ["#ff9ad5", "#0b0b0b"],
  ["#0b0b0b", "#d6ff3f"],
] as const;

/** Teko's capital height, from its OS/2 table (622 of 1000 units). */
const CAP_HEIGHT = 0.622;
/** Past this the letters stop reading as letters. */
const MAX_STRETCH = 3.4;
const GAP = 16;

/** Where the speaker and the type sit. The two never overlap, so no word can cover the face. */
export const KINETIC_LAYOUTS: Record<Page["layout"], { face: PixelRect; type: PixelRect[] }> = {
  top: { face: { x: 0, y: 940, w: 1080, h: 980 }, type: [{ x: 56, y: 236, w: 968, h: 668 }] },
  bottom: { face: { x: 0, y: 0, w: 1080, h: 1000 }, type: [{ x: 56, y: 1040, w: 868, h: 520 }] },
  sandwich: {
    face: { x: 0, y: 640, w: 1080, h: 640 },
    type: [
      { x: 56, y: 236, w: 968, h: 372 },
      { x: 56, y: 1312, w: 868, h: 280 },
    ],
  },
  slit: {
    face: { x: 0, y: 900, w: 1080, h: 420 },
    type: [
      { x: 56, y: 236, w: 968, h: 632 },
      { x: 56, y: 1352, w: 868, h: 240 },
    ],
  },
};

/** Shares the rows out between a layout's type boxes, in reading order. */
function split(page: Page): Row[][] {
  const { rows, layout } = page;
  if (KINETIC_LAYOUTS[layout].type.length === 1) return [rows];
  const at =
    layout === "slit" ? rows.findIndex((r) => r.key) + 1 : Math.max(1, Math.ceil(rows.length / 2));
  return [rows.slice(0, at), rows.slice(at)];
}

/** Heights of the rows spoken so far. The newest takes the most room and squeezes the rest. */
export function rowHeights(rows: Row[], onsets: number[], box: PixelRect, ms: number): number[] {
  const weights = rows.map((row, i) => {
    const arrived = easeOut((ms - onsets[i]!) / 170);
    const next = onsets[i + 1];
    const passed = next === undefined ? 0 : easeOut((ms - next) / 220);
    return arrived * (row.key ? 2 : 1) * (1 + 0.9 * (1 - passed));
  });
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  return rows.map((row, i) => {
    const { width } = rowText(row);
    const natural = ((box.w - (row.key ? 56 : 0)) / width) * CAP_HEIGHT * 100;
    return Math.min((box.h * weights[i]!) / total, natural * MAX_STRETCH + GAP);
  });
}

function rowText(row: Row) {
  const text = row.words.map((w) => w.text).join(" ");
  return { text, width: measureReelText(text, "condensed", 700, 100) };
}

function TypeBox({
  plan,
  rows,
  box,
  ms,
  start,
  paper,
  ink,
  final,
}: {
  plan: EditPlan;
  rows: Row[];
  box: PixelRect;
  ms: number;
  start: number;
  paper: string;
  ink: string;
  final: boolean;
}) {
  const words = plan.transcript.words;
  const now = final ? Infinity : ms;
  const onsets = rows.map((r) => Math.max(start, words[r.words[0]!.index]!.cutStartMs - 60));
  // The first words of the reel are already set on frame 0.
  const heights = rowHeights(rows, onsets, box, start === 0 ? now + 170 : now);
  let y = 0;
  return (
    <svg
      data-kinetic-type
      width={box.w}
      height={box.h}
      viewBox={`0 0 ${box.w} ${box.h}`}
      style={{ position: "absolute", left: box.x, top: box.y, overflow: "hidden" }}
    >
      {rows.map((row, i) => {
        const h = heights[i]!;
        const top = y;
        y += h;
        const letters = h - GAP - (row.key ? 28 : 0);
        if (letters < 6) return null;
        const { width } = rowText(row);
        const inset = row.key ? 28 : 0;
        const scaleX = (box.w - 2 * inset) / width;
        return (
          <g key={row.words[0]!.index} data-kinetic-row={row.key ? "key" : "plain"}>
            {row.key && <rect x={0} y={top} width={box.w} height={h - GAP} fill={ink} />}
            <text
              transform={`translate(${inset} ${top + letters + inset / 2}) scale(${scaleX} ${letters / (CAP_HEIGHT * 100)})`}
              fontSize={100}
              fill={row.key ? paper : ink}
              style={{ ...reelFontCss("condensed", 700), whiteSpace: "pre" }}
            >
              {row.words.map(({ index, text }, j) => {
                // The hook reads in full on the cover frame, with no sound needed.
                const lit = start === 0 ? 1 : clamp((now - words[index]!.cutStartMs + 40) / 90);
                return (
                  <tspan key={index} data-reel-word={index} opacity={0.2 + 0.8 * lit}>
                    {(j ? " " : "") + text}
                  </tspan>
                );
              })}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Kinetic posters: every spoken word is stretched to fill flat colour beside
 * the speaker, and each new line squeezes the ones before it. Teko 700 only.
 */
export function KineticReel(props: LookRenderProps) {
  const { plan, frame, fps, width, height } = props;
  const ms = frameToCutMs(frame, fps, plan.cut.cutDurationMs);
  const pages = kineticPages(plan);
  const index = Math.max(
    0,
    pages.findLastIndex((p) => p.startMs <= ms),
  );
  const page = pages[index]!;
  const [paper, ink] = PALETTES[index % PALETTES.length]!;
  const layout = KINETIC_LAYOUTS[page.layout];
  const type = split(page);
  // The speaker fills the lower half until its words arrive, then is squeezed into the slot.
  const below = type[1]?.[0]?.words[0]?.index;
  const shut =
    layout.type.length === 1
      ? 1
      : below === undefined
        ? 0
        : easeOut((ms - plan.transcript.words[below]!.cutStartMs + 160) / 220);
  const face = {
    ...layout.face,
    h: height + (layout.face.y + layout.face.h - height) * shut - layout.face.y,
  };
  const settle = index ? back((ms - page.startMs) / 200, 2) : 1;
  // The stripes keep crawling, so a held poster is never a frozen frame.
  const crawl = (ms * 0.05) % 56;
  return (
    <div
      data-reel-look="kinetic"
      data-reel-cut-ms={ms}
      data-reel-beat={page.beat.id}
      data-kinetic-layout={page.layout}
      style={{
        position: "relative",
        width,
        height,
        overflow: "hidden",
        backgroundColor: paper,
        backgroundImage: `repeating-linear-gradient(115deg,${ink}12 0 3px,transparent 3px 28px)`,
        backgroundPosition: `${crawl}px 0`,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: face.x,
          top: face.y,
          width: face.w,
          height: face.h,
          overflow: "hidden",
          borderTop: face.y ? `14px solid ${ink}` : undefined,
          borderBottom: face.y + face.h < height ? `14px solid ${ink}` : undefined,
          boxSizing: "border-box",
        }}
      >
        <FootageLayer {...props} width={face.w} height={face.h} />
      </div>
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: `translateX(${(index % 2 ? 90 : -90) * (1 - settle)}px)`,
        }}
      >
        {type.map((rows, i) => (
          <TypeBox
            key={i}
            {...{ plan, rows, ms, paper, ink }}
            box={layout.type[i]!}
            start={page.startMs}
            final={isLastFrame(plan, frame, fps)}
          />
        ))}
      </div>
    </div>
  );
}
