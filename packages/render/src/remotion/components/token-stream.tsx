import { tokenTimes, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import type { Rect } from "../../layout/safe-area";
import { measure, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { boxed, Drawing, Halo, headed, mix, nowMs, phase, useInk } from "./ink";
import { partWords } from "./words";

type Props = ComponentProps["token_stream"];
/** How long a chosen word takes to fly up into the sentence. */
const FLIGHT_MS = 360;
const percent = (p: number) => `${Math.round(p * 1000) / 10}%`;

/** Which word is being chosen at a time, and how far the last one has flown. */
function stateAt(p: Props, ctx: SceneContext, frame: number) {
  const times = tokenTimes(p, ctx.actions ?? []);
  const ms = nowMs(frame, ctx);
  const chosen = times.filter((at) => at <= ms).length;
  const since = chosen ? ms - times[chosen - 1]! : Infinity;
  const flying = since < FLIGHT_MS;
  // The candidates stay up while the chosen word leaves, then the next ones take their place.
  const at = flying || chosen === p.steps.length ? chosen - 1 : chosen;
  const from = at === 0 ? 0 : times[at - 1]! + FLIGHT_MS;
  return { chosen, flight: Math.min(1, since / FLIGHT_MS), flying, at, from };
}

function layout(p: Props, ctx: SceneContext, frame: number) {
  const { stage, tokens, language } = ctx;
  const portrait = stage.aspect === "9:16";
  const words = partWords(language);
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const full = [p.prompt.trim().replace(/\s+/g, " "), ...p.steps.map((s) => s.chosen)].join(" ");
  // Set for the finished sentence, so nothing moves as words arrive.
  const sentence = boxed(full, { ...body, h: body.h * (portrait ? 0.42 : 0.38) }, tokens.fonts, {
    role: "display",
    size: portrait ? 78 : 84,
    minSize: 24,
    weight: 700,
    maxLines: portrait ? 7 : 4,
    lineHeight: 1.18,
    balance: false,
    valign: "top",
  });
  texts.sentence = sentence;
  const top = body.y + body.h * (portrait ? 0.46 : 0.43);
  const area: Rect = { x: body.x, y: top, w: body.w, h: body.y + body.h - top };
  const { at } = stateAt(p, ctx, frame);
  const step = p.steps[at]!;
  const list = [...step.candidates].sort((a, b) => b.p - a.p);
  const rest = 1 - list.reduce((sum, q) => sum + q.p, 0);
  const rows = [
    ...list.map((q) => ({ ...q, rest: false })),
    { word: words.other, p: Math.max(0, rest), rest: true },
  ];
  const rowH = Math.min(area.h / rows.length, portrait ? 104 : 88);
  const labelW = area.w * (portrait ? 0.36 : 0.24);
  const valueW = portrait ? 150 : 170;
  const bars = rows.map((row, i) => {
    const y = area.y + i * rowH;
    texts[`word${i}`] = boxed(row.word, { x: area.x, y, w: labelW, h: rowH - 8 }, tokens.fonts, {
      role: row.rest ? "body" : "display",
      size: row.rest ? 32 : 48,
      minSize: 16,
      weight: row.rest ? 500 : 700,
      maxLines: 2,
      lineHeight: 1.05,
      align: "right",
      keepWords: false,
    });
    texts[`p${i}`] = boxed(
      percent(row.p),
      { x: area.x + area.w - valueW, y, w: valueW, h: rowH - 8 },
      tokens.fonts,
      { role: "mono", size: 40, minSize: 18, weight: 600, align: "right", tabular: true },
    );
    return {
      ...row,
      x: area.x + labelW + 28,
      y: y + rowH * 0.14,
      w: area.w - labelW - valueW - 56,
      h: rowH * 0.62,
    };
  });
  return { texts, bars, sentence };
}

export const tokenStream: ComponentDef<"token_stream"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, bars, sentence } = layout(props, ctx, frame);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const { chosen, flight, flying, at, from } = stateAt(props, ctx, frame);
    const prompt = props.prompt.trim().replace(/\s+/g, " ");
    const starts = props.steps.map(
      (_, i) => [prompt, ...props.steps.slice(0, i).map((s) => s.chosen)].join(" ").length + 1,
    );
    const landed = flying ? chosen - 1 : chosen;
    const shown =
      landed === 0 ? prompt.length : starts[landed - 1]! + props.steps[landed - 1]!.chosen.length;
    let start = 0;
    const lines = sentence.lines.map((line) => {
      const visible = line.slice(0, Math.max(0, shown - start));
      const from2 = start;
      start += line.length + 1;
      return { line, visible, from: from2 };
    });
    /** Where a character of the full sentence sits. */
    const place = (index: number) => {
      const row = Math.max(
        0,
        lines.findLastIndex((l) => l.from <= index),
      );
      const before = lines[row]!.line.slice(0, index - lines[row]!.from);
      return {
        x:
          sentence.rect.x +
          measure(before, sentence.font, sentence.fontSize, sentence.letterSpacing) / 1.04,
        y: sentence.rect.y + row * sentence.leading,
      };
    };
    const slot = place(starts[Math.min(chosen, props.steps.length - 1)]!);
    const { motion } = ctx.tokens;
    const since = nowMs(frame, ctx) - from;
    const grow = (i: number) => phase(ctx, Math.max(0, since - 120 - i * 50) / 420, 0, 1);
    const winner = bars.findIndex((b) => !b.rest && b.word === props.steps[at]!.chosen);
    const settled = flying || chosen === props.steps.length;
    const fly = phase(ctx, flight, 0, 1);
    const to = place(starts[Math.max(0, chosen - 1)]!);
    const source = texts[`word${winner}`]!;
    const longest = Math.max(...bars.map((b) => b.p), 0.01);
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          {!flying && chosen < props.steps.length && (
            <rect
              x={slot.x}
              y={slot.y + sentence.leading * 0.94}
              width={sentence.fontSize * 1.9}
              height={7}
              fill={c.accent}
              opacity={Math.floor(frame / 9) % 2 ? 0.45 : 1}
            />
          )}
          {bars.map((b, i) => {
            const w = b.w * (b.p / longest) * grow(i);
            const won = settled && i === winner;
            const fill = b.rest ? ink.tone("muted", 2) : won ? c.accent : ink.tone("accent", 2);
            const box = { x: b.x, y: b.y, height: b.h, rx: Math.min(ctx.tokens.radius, b.h / 2) };
            return (
              <g key={i}>
                <rect {...box} width={b.w} fill={c.surface} opacity={0.7} />
                {won && (
                  <Halo
                    ink={ink.hand === "print" ? { ...ink, hand: "flat" } : ink}
                    x={b.x + w}
                    y={b.y + b.h / 2}
                    r={b.h * 0.4}
                    color={c.accent}
                    power={0.7}
                  />
                )}
                <rect
                  {...box}
                  width={Math.max(4, w)}
                  fill={fill}
                  stroke={b.rest ? c.muted : c.accent}
                  strokeWidth={2.5}
                />
              </g>
            );
          })}
        </Drawing>
        {texts.title && (
          <TextBlock
            t={texts.title}
            color={c.text}
            style={riseStyle(enter(frame, ctx.fps, motion))}
          />
        )}
        <TextBlock
          t={sentence}
          lines={lines.map((l) => l.visible)}
          color={c.text}
          style={riseStyle(enter(frame, ctx.fps, motion), 20)}
        />
        {bars.map((b, i) => {
          const won = settled && i === winner;
          const color = b.rest ? c.muted : won ? c.accent : c.text;
          const p = enter(frame, ctx.fps, motion, i * 0.6, Math.max(0, from));
          return (
            <div key={i}>
              <TextBlock t={texts[`word${i}`]!} color={color} style={riseStyle(p, 14)} />
              <TextBlock
                t={texts[`p${i}`]!}
                color={won ? c.accent : c.muted}
                style={{ opacity: p }}
              />
            </div>
          );
        })}
        {flying && (
          <TextBlock
            t={{
              ...sentence,
              rect: {
                x: mix(source.rect.x + source.rect.w - source.width, to.x, fly),
                y: mix(source.rect.y, to.y, fly) - Math.sin(fly * Math.PI) * 26,
                w: 900,
                h: sentence.leading,
              },
              lines: [props.steps[at]!.chosen],
              fontSize: mix(source.fontSize, sentence.fontSize, fly),
            }}
            color={c.accent}
          />
        )}
      </>
    );
  },
};
