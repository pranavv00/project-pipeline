import { useMemo } from "react";
import type { ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import { chooseFont, hasDevanagari, wrap } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { Card, fontCss, TextBlock } from "../ui";
import { boxed, mix, useInk } from "./ink";

type Props = ComponentProps["script_scroll"];
interface Row {
  text: string;
  kind: "heading" | "line" | "gap";
  /** The narration line this row belongs to, from 1. */
  line: number;
  first: boolean;
}

function frameOf(p: Props, ctx: SceneContext) {
  const b = ctx.stage.content;
  const portrait = ctx.stage.aspect === "9:16";
  const w = portrait ? b.w : Math.min(b.w, 1320);
  const sheet = { x: b.x + (b.w - w) / 2, y: b.y, w, h: b.h };
  const size = portrait ? 40 : 38;
  const devanagari = p.lines.some((l) => hasDevanagari(l.text));
  const leading = Math.round(size * (devanagari ? 1.6 : 1.45));
  const margin = portrait ? 96 : 150;
  const header = 84;
  return { sheet, size, leading, margin, header };
}
function rowsOf(p: Props, ctx: SceneContext): Row[] {
  const { sheet, size, margin } = frameOf(p, ctx);
  const width = sheet.w - margin - 64;
  const set = (text: string, role: "body" | "mono") =>
    wrap(text, chooseFont(text, role, role === "mono" ? 600 : 500, ctx.tokens.fonts), size, width);
  return p.lines.flatMap((l, i): Row[] => [
    ...(l.heading
      ? [
          ...(i ? [{ text: "", kind: "gap" as const, line: i, first: false }] : []),
          ...set(l.heading, "mono").map((text) => ({
            text,
            kind: "heading" as const,
            line: i + 1,
            first: false,
          })),
        ]
      : []),
    ...set(l.text, "body").map((text, k) => ({
      text,
      kind: "line" as const,
      line: i + 1,
      first: k === 0,
    })),
    { text: "", kind: "gap", line: i + 1, first: false },
  ]);
}
const title = (p: Props, ctx: SceneContext) => {
  const { sheet, header, margin } = frameOf(p, ctx);
  return boxed(
    p.title,
    { x: sheet.x + margin, y: sheet.y, w: sheet.w - margin - 64, h: header },
    ctx.tokens.fonts,
    { role: "serif", size: 40, minSize: 20, weight: 700, maxLines: 2, lineHeight: 1.05 },
  );
};

export const scriptScroll: ComponentDef<"script_scroll"> = {
  layout: (p, ctx) => ({ texts: { title: title(p, ctx) } }),
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const rows = useMemo(() => rowsOf(props, ctx), [props, ctx]);
    const { sheet, size, leading, margin, header } = frameOf(props, ctx);
    const { c, tone, defs, hand } = useInk(ctx.tokens);
    const seen = enter(frame, ctx.fps, ctx.tokens.motion);
    const view = sheet.h - header;
    // The reading line sits a third of the way down, and the scroll ends with it on the last row.
    const reading = Math.round(view * 0.36);
    const at = Math.min(rows.length - 2, 0.5 + (frame / ctx.fps) * props.linesPerSecond);
    const now = rows[Math.floor(Math.max(0, at))]!.line;
    const from = Math.max(0, Math.floor(at - reading / leading) - 1);
    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: Math.min(1, seen * 2),
          transform: `translateY(${mix(70, 0, seen)}px)`,
        }}
      >
        <Card {...sheet} tokens={ctx.tokens}>
          {hand === "print" && (
            <svg width={sheet.w} height={sheet.h} style={{ position: "absolute" }}>
              {defs}
              <rect width={margin - 26} height={sheet.h} fill={tone("muted", 1)} opacity={0.5} />
            </svg>
          )}
          <div
            style={{
              position: "absolute",
              left: margin - 26,
              top: 0,
              bottom: 0,
              borderLeft: `2px solid ${c.accent}`,
              opacity: 0.6,
            }}
          />
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: header,
              bottom: 0,
              overflow: "hidden",
              borderTop: `2px solid ${c.muted}`,
              whiteSpace: "pre",
              fontSize: size,
              lineHeight: `${leading}px`,
            }}
          >
            {rows.slice(from, from + Math.ceil(view / leading) + 3).map((row, i) => {
              const k = from + i;
              const live = row.line === now && row.kind === "line";
              const heading = row.kind === "heading";
              const font = chooseFont(
                row.text,
                heading ? "mono" : "body",
                heading ? 600 : 500,
                ctx.tokens.fonts,
              );
              return (
                <div
                  key={k}
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    top: reading + (k - at) * leading,
                    height: leading,
                    ...fontCss(font),
                    color: heading ? c.accent : live ? c.text : c.muted,
                    background: live ? `${c.accent}1f` : undefined,
                  }}
                >
                  {row.first && (
                    <span
                      style={{
                        position: "absolute",
                        width: margin - 44,
                        textAlign: "right",
                        fontSize: size * 0.62,
                        color: live ? c.accent : c.muted,
                        ...fontCss(chooseFont("0", "mono", 500, ctx.tokens.fonts)),
                      }}
                    >
                      {row.line}
                    </span>
                  )}
                  <span style={{ position: "absolute", left: margin }}>{row.text}</span>
                </div>
              );
            })}
          </div>
        </Card>
        <TextBlock t={title(props, ctx)} color={c.text} />
      </div>
    );
  },
};
