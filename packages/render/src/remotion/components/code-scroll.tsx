import { useMemo } from "react";
import type { ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import { chooseFont, measure } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { Card, fontCss, luminance, readableOn, TextBlock } from "../ui";
import { boxed, useInk } from "./ink";
import { SYNTAX_DARK, tokenize, type TokenKind } from "./syntax";

type Props = ComponentProps["code_scroll"];
interface Row {
  file: number;
  number: number;
  text: string;
}
const HEADER = 76;

const rowsOf = (p: Props): Row[] =>
  p.files.flatMap(({ code }, file) =>
    code
      .replace(/\t/g, "  ")
      .replace(/\n+$/, "")
      .split("\n")
      .map((text, i) => ({ file, number: i + 1, text })),
  );
/** The row at the top of the window. The scroll stops with the last row at the bottom. */
function topRow(p: Props, ctx: SceneContext, rows: number, shown: number, frame: number) {
  return Math.min(Math.max(0, rows - shown), (frame / ctx.fps) * p.linesPerSecond);
}
function frameOf(ctx: SceneContext) {
  const b = ctx.stage.content;
  const portrait = ctx.stage.aspect === "9:16";
  const size = portrait ? 25 : 27;
  const leading = Math.round(size * 1.5);
  const window = { x: b.x, y: b.y + HEADER, w: b.w, h: b.h - HEADER };
  return { b, size, leading, window, shown: Math.floor(window.h / leading) };
}
function header(p: Props, ctx: SceneContext, row: Row) {
  const { b } = frameOf(ctx);
  const count = String(row.number).padStart(4, "0");
  const spec = { role: "mono", size: 30, minSize: 18, weight: 600 } as const;
  const at = { y: b.y, h: HEADER };
  return {
    path: boxed(
      p.files[row.file]!.path,
      { ...at, x: b.x + 118, w: b.w - 118 - 150 },
      ctx.tokens.fonts,
      { ...spec, keepWords: false, maxLines: 2 },
    ),
    line: boxed(count, { ...at, x: b.x + b.w - 140, w: 112 }, ctx.tokens.fonts, {
      ...spec,
      align: "right",
    }),
  };
}

export const codeScroll: ComponentDef<"code_scroll"> = {
  layout(p, ctx, frame) {
    const rows = rowsOf(p);
    const { shown } = frameOf(ctx);
    return { texts: header(p, ctx, rows[Math.floor(topRow(p, ctx, rows.length, shown, frame))]!) };
  },
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const rows = useMemo(() => rowsOf(props), [props]);
    const { b, size, leading, window, shown } = frameOf(ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const top = topRow(props, ctx, rows.length, shown, frame);
    const first = Math.floor(top);
    const texts = header(props, ctx, rows[first]!);
    const mono = chooseFont("x", "mono", 500, ctx.tokens.fonts);
    const gutter = measure("0000", mono, size) + 34;
    const dark = luminance(c.surface) < 0.25;
    // The editor palette is tuned for black; other grounds take the look's own inks.
    const own: Record<TokenKind, string> = {
      keyword: c.accent,
      string: readableOn(c.surface, c.positive, c.text),
      number: readableOn(c.surface, c.accentAlt, c.text),
      comment: c.muted,
      fn: readableOn(c.surface, c.accentAlt, c.text),
      plain: c.text,
      punct: c.muted,
    };
    const palette = dark && ink.hand === "glow" ? SYNTAX_DARK : own;
    const seen = enter(frame, ctx.fps, ctx.tokens.motion);
    const focus = first + Math.floor(shown * 0.42);
    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: Math.min(1, seen * 2),
          transform: `translateY(${(1 - seen) * 60}px)`,
        }}
      >
        <Card x={b.x} y={b.y} w={b.w} h={b.h} tokens={ctx.tokens}>
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 0,
              height: HEADER,
              borderBottom: `2px solid ${c.muted}`,
            }}
          >
            {[c.negative, c.accentAlt, c.positive].map((color, i) => (
              <div
                key={i}
                style={{
                  position: "absolute",
                  left: 28 + i * 26,
                  top: HEADER / 2 - 8,
                  width: 16,
                  height: 16,
                  borderRadius: ctx.tokens.radius > 0 ? 8 : 0,
                  background: color,
                }}
              />
            ))}
          </div>
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: HEADER + 2,
              bottom: 0,
              overflow: "hidden",
              whiteSpace: "pre",
              ...fontCss(mono),
              fontSize: size,
              lineHeight: `${leading}px`,
            }}
          >
            {rows.slice(first, first + Math.ceil(window.h / leading) + 1).map((row, i) => {
              const at = first + i;
              const opens = row.number === 1 && row.file > 0;
              return (
                <div
                  key={at}
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    top: (at - top) * leading + 8,
                    height: leading,
                    background: at === focus ? `${c.accent}2e` : undefined,
                    borderTop: opens ? `3px solid ${c.accent}` : undefined,
                  }}
                >
                  <span
                    style={{
                      position: "absolute",
                      width: gutter - 18,
                      textAlign: "right",
                      color: at === focus ? c.accent : c.muted,
                      opacity: at === focus ? 1 : 0.7,
                    }}
                  >
                    {row.number}
                  </span>
                  <span style={{ position: "absolute", left: gutter + 10 }}>
                    {tokenize(row.text, "ts").map((run, k) => (
                      <span key={k} style={{ color: palette[run.kind] }}>
                        {run.text}
                      </span>
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
        <TextBlock t={texts.path} color={c.text} />
        <TextBlock t={texts.line} color={c.accent} />
      </div>
    );
  },
};
