import { chatKeys, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import { fitText, measure, place, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { Card, TextBlock } from "../ui";
import { boxed, Drawing, nowMs, pick, useInk } from "./ink";
import { partWords } from "./words";

type Props = ComponentProps["chat_window"];
const BAR = 78;

/** Terminals print down the page; everything else talks in bubbles from two sides. */
const isTerminal = (ctx: SceneContext) => ctx.tokens.look.card === "outline";

function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens, language } = ctx;
  const portrait = stage.aspect === "9:16";
  const b = stage.content;
  const w = portrait ? b.w : Math.min(b.w, 1420);
  const card = { x: b.x + (b.w - w) / 2, y: b.y, w, h: b.h };
  const terminal = isTerminal(ctx);
  const texts: Record<string, PlacedText> = {};
  const small = { role: "mono", minSize: 16, weight: 600 } as const;
  texts.title = boxed(
    p.title,
    { x: card.x + 124, y: card.y, w: w * 0.62 - 124, h: BAR },
    tokens.fonts,
    {
      ...small,
      size: 34,
    },
  );
  texts.tag = boxed(
    partWords(language).illustration,
    { x: card.x + w * 0.66, y: card.y, w: w * 0.34 - 36, h: BAR },
    tokens.fonts,
    { ...small, weight: 500, size: 25, align: "right" },
  );
  const pad = portrait ? 34 : 48;
  const inner = { x: card.x + pad, y: card.y + BAR + 24, w: w - 2 * pad, h: card.h - BAR - 48 };
  const role = terminal ? ("mono" as const) : ("body" as const);
  const padX = terminal ? 0 : 30;
  const widest = terminal ? inner.w : inner.w * (portrait ? 0.86 : 0.74);
  // One size for the whole chat: the largest at which every message fits the window.
  for (let size = portrait ? 48 : 46; ; size -= 1) {
    const name = Math.max(18, Math.round(size * 0.58));
    const padY = terminal ? 2 : Math.round(size * 0.42);
    const gap = Math.round(size * (terminal ? 0.55 : 0.6));
    const fits = p.messages.map((m) => {
      const spec = {
        role,
        weight: 500,
        lineHeight: 1.26,
        maxLines: 40,
        minSize: size,
        size,
        keepWords: false,
      };
      return {
        who: fitText(
          {
            ...small,
            text: p.people[m.from],
            size: name,
            minSize: 13,
            maxLines: 1,
            lineHeight: 1.3,
            align: m.from === "person" && !terminal ? "right" : "left",
          },
          widest,
          tokens.fonts,
        ),
        text: fitText(
          { ...spec, text: m.text.replace(/\s+/g, " ") },
          widest - 2 * padX,
          tokens.fonts,
        ),
      };
    });
    const height =
      fits.reduce((h, f) => h + f.who.height + f.text.height + 2 * padY, 0) +
      gap * (fits.length - 1);
    if (height > inner.h && size > 14) continue;
    let y = inner.y + (terminal ? 0 : Math.max(0, (inner.h - height) / 2));
    const bubbles = fits.map((f, i) => {
      const mine = p.messages[i]!.from === "person" && !terminal;
      const bw = terminal ? inner.w : f.text.width + 2 * padX;
      const x = mine ? inner.x + inner.w - bw : inner.x;
      texts[`who${i}`] = place(f.who, {
        x: mine ? inner.x + inner.w - widest : x,
        y,
        w: widest,
        h: f.who.height,
      });
      y += f.who.height;
      const bubble = { x, y, w: bw, h: f.text.height + 2 * padY };
      texts[`text${i}`] = place(
        { ...f.text, overflow: f.text.overflow || height > inner.h },
        {
          x: x + padX,
          y: y + padY,
          w: Math.min(widest - 2 * padX, terminal ? inner.w : f.text.width + 1),
          h: f.text.height,
        },
      );
      y += bubble.h + gap;
      return bubble;
    });
    return { texts, card, bubbles, terminal };
  }
}

export const chatWindow: ComponentDef<"chat_window"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, card, bubbles, terminal } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const ms = nowMs(frame, ctx);
    const keys = chatKeys(props, ctx.actions ?? []);
    const seen = enter(frame, ctx.fps, ctx.tokens.motion);
    const live = keys.findLastIndex((k) => k[0]!.atMs <= ms);
    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: Math.min(1, seen * 1.8),
          transform: `translateY(${(1 - seen) * 50}px)`,
        }}
      >
        <Card {...card} tokens={ctx.tokens} />
        <Drawing stage={ctx.stage} ink={ink}>
          <rect
            x={card.x + 3}
            y={card.y + 3}
            width={card.w - 6}
            height={BAR - 4}
            rx={Math.max(0, ctx.tokens.radius - 4)}
            fill={ink.tone("muted", 1)}
          />
          <path d={`M${card.x} ${card.y + BAR}h${card.w}`} stroke={c.muted} strokeWidth={2.5} />
          {[0, 1, 2].map((i) =>
            terminal ? (
              <rect
                key={i}
                x={card.x + 32 + i * 28}
                y={card.y + BAR / 2 - 8}
                width={16}
                height={16}
                fill={i === pick(ctx, 3) ? c.accent : "none"}
                stroke={c.accent}
                strokeWidth={2.5}
              />
            ) : (
              <circle
                key={i}
                cx={card.x + 40 + i * 28}
                cy={card.y + BAR / 2}
                r={8}
                fill={i === pick(ctx, 3) ? c.accent : "none"}
                stroke={c.accent}
                strokeWidth={2.5}
              />
            ),
          )}
          {!terminal &&
            bubbles.map((q, i) => {
              if (i > live) return null;
              const mine = props.messages[i]!.from === "person";
              const p = enter(frame, ctx.fps, ctx.tokens.motion, 0, keys[i]![0]!.atMs - 90, 240);
              const r = Math.min(26, q.h / 2, ctx.tokens.radius + 8);
              const tail = mine
                ? `M${q.x + q.w - 40} ${q.y + q.h - 2}h34l-6 20Z`
                : `M${q.x + 40} ${q.y + q.h - 2}h-34l6 20Z`;
              const origin = mine ? q.x + q.w : q.x;
              return (
                <g
                  key={i}
                  opacity={p}
                  transform={`translate(${origin} ${q.y + q.h}) scale(${0.9 + 0.1 * p}) translate(${-origin} ${-(q.y + q.h)})`}
                >
                  <path
                    d={tail}
                    fill={mine ? c.accent : c.background}
                    stroke={mine ? c.accent : c.muted}
                    strokeWidth={2.5}
                  />
                  <rect
                    x={q.x}
                    y={q.y}
                    width={q.w}
                    height={q.h}
                    rx={r}
                    fill={mine ? c.accent : c.background}
                    stroke={mine ? c.accent : c.muted}
                    strokeWidth={2.5}
                  />
                </g>
              );
            })}
        </Drawing>
        <TextBlock t={texts.title!} color={c.text} />
        <TextBlock t={texts.tag!} color={c.muted} />
        {props.messages.map((m, i) => {
          if (i > live) return null;
          const t = texts[`text${i}`]!;
          const typed = keys[i]!.filter((k) => k.atMs <= ms)
            .map((k) => k.segment)
            .join("");
          const full = m.text.replace(/\s+/g, " ");
          let cursor = 0;
          let row = 0;
          const lines = t.lines.map((line, k) => {
            const from = full.indexOf(line, cursor);
            cursor = from + line.length;
            if (typed.length >= from) row = k;
            return typed.slice(from, cursor);
          });
          const mine = m.from === "person";
          const color = terminal ? (mine ? c.text : c.accent) : mine ? ink.onAccent : c.text;
          return (
            <div key={i}>
              <TextBlock t={texts[`who${i}`]!} color={c.muted} />
              <TextBlock t={t} lines={lines} color={color} />
              {i === live && (
                <div
                  style={{
                    position: "absolute",
                    left: t.rect.x + measure(lines[row]!, t.font, t.fontSize) / 1.04 + 5,
                    top: t.rect.y + row * t.leading + t.leading * 0.16,
                    width: terminal ? t.fontSize * 0.55 : 4,
                    height: t.leading * 0.7,
                    background: color,
                    opacity: typed.length < full.length || Math.floor(frame / 12) % 2 ? 1 : 0,
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
    );
  },
};
