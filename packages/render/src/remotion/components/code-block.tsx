import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps, DesignTokens } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import {
  fitText,
  measure,
  nearestWeight,
  place,
  type FittedText,
  type PlacedText,
} from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["code_block"];

const HEADER = 72;
const PAD = 34;
const LEADING = 1.5;
const NO_WRAP_FLOOR = 22;
const CAPTION_GAP = 40;

/** Breaks a code line between characters only, keeping its indentation. */
function breakCode(line: string, fits: (s: string) => boolean): string[] {
  if (line === "") return [""];
  const rows: string[] = [];
  let row = "";
  for (const ch of line) {
    if (row && !fits(row + ch)) {
      rows.push(row);
      row = "";
    }
    row += ch;
  }
  rows.push(row);
  return rows;
}

/**
 * The largest mono size at which every code line, broken into rows where it
 * is too long, fits the code area. Code is never reflowed on spaces.
 */
export function fitCode(
  code: string,
  area: Rect,
  fonts: DesignTokens["fonts"],
  maxSize: number,
  minSize: number,
) {
  const lines = code.replace(/\t/g, "  ").split("\n");
  const gutterChars = String(lines.length).length;
  const font = {
    family: fonts.mono,
    weight: nearestWeight(fonts.mono, 500),
    fallback: fonts.devanagari,
  };
  // First choice: the largest size, down to NO_WRAP_FLOOR, at which no line needs breaking.
  for (let size = maxSize; size >= NO_WRAP_FLOOR; size = Math.floor(size * 0.94)) {
    const width = area.w - measure("0".repeat(gutterChars), font, size) - size;
    const unbroken = lines.every((line) => measure(line, font, size) <= width);
    if (unbroken && lines.length * Math.round(size * LEADING) <= area.h) {
      maxSize = size;
      break;
    }
  }
  for (let size = maxSize; ; size = Math.max(minSize, Math.floor(size * 0.94))) {
    const gutter = measure("0".repeat(gutterChars), font, size) + size;
    const width = area.w - gutter;
    const rows = lines.map((line, i) => ({
      line: i + 1,
      rows: breakCode(line, (s) => measure(s, font, size) <= width),
    }));
    const leading = Math.round(size * LEADING);
    const total = rows.reduce((n, r) => n + r.rows.length, 0);
    if (total * leading <= area.h || size === minSize) {
      return { size, leading, gutter, rows, font, overflow: total * leading > area.h };
    }
  }
}

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1500);
  const x = c.x + (c.w - w) / 2;
  const texts: Record<string, PlacedText> = {};
  let bottom = c.y + c.h;
  let caption: ReturnType<typeof fitText> | null = null;
  if (props.caption) {
    const t = fitText(
      {
        text: props.caption,
        role: "body",
        weight: 400,
        size: portrait ? 38 : 36,
        minSize: 26,
        maxLines: 2,
        lineHeight: 1.3,
      },
      w,
      tokens.fonts,
    );
    caption = t;
    bottom -= t.height + CAPTION_GAP;
  }
  const lang = fitText(
    {
      text: props.language,
      role: "mono",
      weight: 500,
      size: 28,
      minSize: 20,
      maxLines: 1,
      lineHeight: 1.2,
      align: "right",
      uppercase: true,
      letterSpacing: 0.08,
    },
    w * 0.5,
    tokens.fonts,
  );
  const area = {
    x: x + PAD,
    y: c.y + HEADER + PAD,
    w: w - PAD * 2,
    h: bottom - c.y - HEADER - PAD * 2,
  };
  const code = fitCode(props.code, area, tokens.fonts, portrait ? 36 : 34, 16);
  // The window shrinks to its code, so a short snippet sits in a short window.
  const used = code.rows.reduce((n, r) => n + r.rows.length, 0) * code.leading;
  // The window and its caption are centred together, the caption just under the window.
  const windowH = HEADER + PAD * 2 + used;
  const group = windowH + (caption ? CAPTION_GAP + caption.height : 0);
  const window: Rect = { x, y: c.y + Math.max(0, (c.h - group) / 2), w, h: windowH };
  if (caption)
    texts.caption = place(caption, {
      x,
      y: window.y + windowH + CAPTION_GAP,
      w,
      h: caption.height,
    });
  texts.language = place(lang, {
    x: x + w * 0.5 - PAD,
    y: window.y + (HEADER - lang.height) / 2,
    w: w * 0.5,
    h: lang.height,
  });

  let row = 0;
  const highlightRows: Rect[] = [];
  for (const { line, rows } of code.rows) {
    const top = window.y + HEADER + PAD + row * code.leading;
    const number: FittedText = {
      spec: {
        text: String(line),
        role: "mono",
        weight: 500,
        size: code.size,
        minSize: code.size,
        maxLines: 1,
        lineHeight: LEADING,
        align: "right",
        tabular: true,
      },
      font: code.font,
      fontSize: code.size,
      letterSpacing: 0,
      leading: code.leading,
      lines: [String(line)],
      width: measure(String(line), code.font, code.size),
      height: code.leading,
      overflow: false,
    };
    texts[`n${line}`] = place(number, {
      x: area.x,
      y: top,
      w: code.gutter - code.size,
      h: code.leading,
    });
    rows.forEach((text, j) => {
      const fitted: FittedText = {
        ...number,
        spec: { ...number.spec, text, align: "left" },
        lines: [text],
        width: measure(text, code.font, code.size),
        overflow: code.overflow,
      };
      texts[`r${row + j}`] = place(fitted, {
        x: area.x + code.gutter,
        y: top + j * code.leading,
        w: area.w - code.gutter,
        h: code.leading,
      });
    });
    if (props.highlightLines.includes(line))
      highlightRows.push({ x, y: top, w, h: rows.length * code.leading });
    row += rows.length;
  }
  return { texts, window, highlightRows, rowCount: row };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts, window, highlightRows, rowCount } = layout(props, ctx);
  const { colors, motion, radius } = ctx.tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  const typing = Math.round(
    rowCount * enter(frame, ctx.fps, { ...motion, enterMs: motion.enterMs * 3 }, 0, motion.enterMs),
  );
  const dots = ["#FF5F57", "#FEBC2E", "#28C840"];
  return (
    <AbsoluteFill>
      <div style={{ ...riseStyle(p(0), 40), position: "absolute", inset: 0 }}>
        <div
          style={{
            position: "absolute",
            left: window.x,
            top: window.y,
            width: window.w,
            height: window.h,
            borderRadius: radius,
            background: "#0A0C10",
            border: `2px solid ${colors.text}1f`,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: HEADER,
              background: "#151922",
              display: "flex",
              alignItems: "center",
              gap: 14,
              paddingLeft: PAD,
            }}
          >
            {dots.map((d) => (
              <div key={d} style={{ width: 20, height: 20, borderRadius: 10, background: d }} />
            ))}
          </div>
        </div>
        {highlightRows.map((r, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              left: r.x,
              top: r.y,
              width: r.w,
              height: r.h,
              background: `${colors.accent}26`,
              borderLeft: `8px solid ${colors.accent}`,
            }}
          />
        ))}
        <TextBlock t={texts.language!} color="#8B93A7" />
        {Object.entries(texts)
          .filter(([k]) => /^n\d+$/.test(k))
          .map(([k, t]) => (
            <TextBlock key={k} t={t} color="#5C6370" />
          ))}
        {Object.entries(texts)
          .filter(([k]) => /^r\d+$/.test(k))
          .map(([k, t]) => (
            <TextBlock
              key={k}
              t={t}
              color="#E6EDF3"
              style={{ opacity: Number(k.slice(1)) < typing ? 1 : 0 }}
            />
          ))}
      </div>
      {texts.caption && (
        <TextBlock t={texts.caption} color={colors.text} style={riseStyle(p(3), 20)} />
      )}
    </AbsoluteFill>
  );
}

export const codeBlock: ComponentDef<"code_block"> = { layout, View };
