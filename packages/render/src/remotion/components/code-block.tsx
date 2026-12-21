import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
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
import { enter, msToFrames, sceneFrame } from "../motion";
import { fontCss, riseStyle, TextBlock } from "../ui";
import { SYNTAX_DARK, tokenize } from "./syntax";

type Props = ComponentProps["code_block"];

const HEADER = 64;
const PAD = 36;
const LEADING = 1.45;
const NO_WRAP_FLOOR = 24;
const CAPTION_GAP = 40;
/** The editor ground. Fixed, because the syntax colours are tuned for it. */
const EDITOR = { ground: "#0E1116", bar: "#171B22", gutter: "#5C6675", rule: "#242A33" };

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
  const gutterChars = Math.max(2, String(lines.length).length);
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
      text: line,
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
        role: "display",
        weight: 700,
        size: portrait ? 52 : 56,
        minSize: 32,
        maxLines: 2,
        lineHeight: 1.15,
        uppercase: tokens.look.uppercaseHeadlines,
      },
      w,
      tokens.fonts,
    );
    caption = t;
    bottom -= t.height + CAPTION_GAP;
  }
  const lang = fitText(
    {
      text: props.variant === "terminal" ? "zsh" : props.language,
      role: "mono",
      weight: 500,
      size: 28,
      minSize: 22,
      maxLines: 1,
      lineHeight: 1.2,
      align: "right",
      letterSpacing: 0.04,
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
  const code = fitCode(props.code, area, tokens.fonts, portrait ? 48 : 46, portrait ? 22 : 20);
  const used = code.rows.reduce((n, r) => n + r.rows.length, 0) * code.leading;
  // The window shrinks to its code; window and caption are centred together.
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
  const marks: Array<Rect & { line: number; kind: "highlight" | "added" | "removed" }> = [];
  const rowsMeta: Array<{ key: string; line: number; text: string; first: boolean }> = [];
  for (const { line, rows } of code.rows) {
    const top = window.y + HEADER + PAD + row * code.leading;
    const base: FittedText = {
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
    texts[`n${line}`] = place(base, {
      x: area.x,
      y: top,
      w: code.gutter - code.size,
      h: code.leading,
    });
    rows.forEach((text, j) => {
      const fitted: FittedText = {
        ...base,
        spec: { ...base.spec, text, align: "left", tabular: false },
        lines: [text],
        width: measure(text, code.font, code.size),
        overflow: code.overflow,
      };
      const key = `r${row + j}`;
      texts[key] = place(fitted, {
        x: area.x + code.gutter,
        y: top + j * code.leading,
        w: area.w - code.gutter,
        h: code.leading,
      });
      rowsMeta.push({ key, line, text, first: j === 0 });
    });
    const kind = props.added.includes(line)
      ? "added"
      : props.removed.includes(line)
        ? "removed"
        : props.highlightLines.includes(line)
          ? "highlight"
          : null;
    if (kind) marks.push({ x, y: top, w, h: rows.length * code.leading, line, kind });
    row += rows.length;
  }
  return { texts, window, marks, rowsMeta, rowCount: row, gutter: code.gutter, areaX: area.x };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, window, marks, rowsMeta, rowCount, areaX } = layout(props, ctx);
  const { tokens, fps, durationInFrames } = ctx;
  const { colors, motion, radius } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  const sceneMs = (durationInFrames / fps) * 1000;
  // Typing: rows appear left to right over at most 40 percent of the scene.
  const typeStart = motion.enterMs * 0.7;
  const typeMs = Math.min(sceneMs * 0.4, Math.max(500, rowCount * 140));
  const perRow = typeMs / Math.max(1, rowCount);
  const typed = (i: number) =>
    interpolate(
      frame,
      [msToFrames(typeStart + i * perRow, fps), msToFrames(typeStart + (i + 1) * perRow, fps)],
      [0, 1],
      {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      },
    );
  const typedRows = rowsMeta.filter((_, i) => typed(i) > 0).length;
  // Marked lines light up one after another once the code is in.
  const markStart = typeStart + typeMs + 200;
  const markSpan = Math.max(300, (sceneMs * 0.85 - markStart) / Math.max(1, marks.length));
  const terminal = props.variant === "terminal";
  const tone = { added: colors.positive, removed: colors.negative, highlight: colors.accent };
  const sign = { added: "+", removed: "−", highlight: "" };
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
            borderRadius: Math.max(10, Math.min(radius, 22)),
            background: terminal ? "#08090B" : EDITOR.ground,
            border: `2px solid ${terminal ? "#1E2229" : EDITOR.rule}`,
            boxShadow: "0 40px 100px -30px #000000cc",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: HEADER,
              background: terminal ? "#121418" : EDITOR.bar,
              borderBottom: `2px solid ${EDITOR.rule}`,
              display: "flex",
              alignItems: "center",
              gap: 14,
              paddingLeft: PAD,
            }}
          >
            {["#FF5F57", "#FEBC2E", "#28C840"].map((d) => (
              <div key={d} style={{ width: 20, height: 20, borderRadius: 10, background: d }} />
            ))}
          </div>
        </div>
        {marks.map((m, i) => {
          const on = enter(frame, fps, motion, 0, markStart + i * markSpan);
          const color = tone[m.kind];
          return (
            <div key={i}>
              <div
                style={{
                  position: "absolute",
                  left: m.x,
                  top: m.y,
                  width: m.w * on,
                  height: m.h,
                  background: `${color}2e`,
                }}
              />
              <div
                style={{
                  position: "absolute",
                  left: m.x,
                  top: m.y,
                  width: 8,
                  height: m.h * on,
                  background: color,
                }}
              />
              {m.kind !== "highlight" && (
                <div
                  style={{
                    position: "absolute",
                    left: areaX - 4,
                    top: m.y,
                    height: m.h,
                    ...fontCss(texts[`n${m.line}`]!.font),
                    fontSize: texts[`n${m.line}`]!.fontSize,
                    lineHeight: `${texts[`n${m.line}`]!.leading}px`,
                    color,
                    opacity: on,
                  }}
                >
                  {sign[m.kind]}
                </div>
              )}
            </div>
          );
        })}
        <TextBlock t={texts.language!} color="#8B93A7" />
        {Object.entries(texts)
          .filter(([k]) => /^n\d+$/.test(k))
          .map(([k, t]) => {
            const line = Number(k.slice(1));
            const diff = props.added.includes(line) || props.removed.includes(line);
            return (
              <TextBlock
                key={k}
                t={t}
                color={EDITOR.gutter}
                lines={terminal ? [""] : diff ? [""] : undefined}
                style={{ opacity: typed(rowsMeta.findIndex((r) => r.line === line)) > 0 ? 1 : 0 }}
              />
            );
          })}
        {rowsMeta.map((row, i) => {
          const t = texts[row.key]!;
          const progress = typed(i);
          if (progress <= 0) return null;
          const removed = props.removed.includes(row.line);
          const prompt = terminal && row.first && row.text.startsWith("$");
          const runs = terminal
            ? [{ text: row.text, kind: prompt ? ("plain" as const) : ("comment" as const) }]
            : tokenize(row.text, props.language);
          return (
            <div
              key={row.key}
              style={{
                position: "absolute",
                left: t.rect.x,
                top: t.rect.y,
                width: t.rect.w,
                height: t.rect.h,
                ...fontCss(t.font),
                fontSize: t.fontSize,
                lineHeight: `${t.leading}px`,
                whiteSpace: "pre",
                clipPath: `inset(0 ${(1 - progress) * 100}% 0 0)`,
                textDecoration: removed ? "line-through" : undefined,
                textDecorationColor: `${colors.negative}aa`,
                opacity: removed ? 0.7 : 1,
              }}
            >
              {runs.map((run, j) => (
                <span
                  key={j}
                  style={{
                    color: prompt && j === 0 ? "#E6EDF3" : SYNTAX_DARK[run.kind],
                  }}
                >
                  {prompt && j === 0 ? (
                    <>
                      <span style={{ color: colors.accent }}>$</span>
                      {run.text.slice(1)}
                    </>
                  ) : (
                    run.text
                  )}
                </span>
              ))}
            </div>
          );
        })}
        {/* The cursor sits at the end of the last typed row while typing, then blinks. */}
        {(() => {
          const i = Math.max(0, typedRows - 1);
          const row = rowsMeta[i];
          if (!row) return null;
          const t = texts[row.key]!;
          const w = measure(row.text, t.font, t.fontSize) / 1.04;
          const blink = Math.floor(frame / (fps * 0.5)) % 2 === 0;
          const progress = typed(i);
          return (
            <div
              style={{
                position: "absolute",
                left: t.rect.x + w * progress + 4,
                top: t.rect.y + t.leading * 0.15,
                width: Math.round(t.fontSize * 0.55),
                height: t.leading * 0.7,
                background: colors.accent,
                opacity: progress < 1 || blink ? 0.9 : 0,
              }}
            />
          );
        })()}
      </div>
      {texts.caption && (
        <TextBlock t={texts.caption} color={colors.text} reveal={(i) => p(i + 2, typeStart)} />
      )}
    </AbsoluteFill>
  );
}

export const codeBlock: ComponentDef<"code_block"> = { layout, View };
