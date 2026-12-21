import { blendAttention, queryTimes, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import type { Rect } from "../../layout/safe-area";
import { chooseFont, measure, type PlacedText, type TextSpec } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import {
  boxed,
  Drawing,
  Halo,
  headed,
  Mark,
  mix,
  nowMs,
  phase,
  playhead,
  Stroke,
  useInk,
} from "./ink";

type Props = ComponentProps["attention_arcs"];
const percent = (w: number) => `${Math.round(w * 100)}%`;

function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens } = ctx;
  const portrait = stage.aspect === "9:16";
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const n = p.words.length;
  const spec: Omit<TextSpec, "text" | "size"> = {
    role: "display",
    weight: 700,
    minSize: 18,
    maxLines: 1,
    lineHeight: 1.2,
  };
  if (portrait) {
    const rowH = Math.min(body.h / n, 120);
    const top = body.y + (body.h - rowH * n) / 2;
    const w = body.w * 0.4;
    const size = Math.min(
      ...p.words.map(
        (word) =>
          boxed(word, { x: 0, y: 0, w, h: rowH - 6 }, tokens.fonts, { ...spec, size: 62 }).fontSize,
      ),
    );
    const words = p.words.map((word, i): Rect => {
      const rect = { x: body.x, y: top + i * rowH, w, h: rowH - 6 };
      texts[`word${i}`] = boxed(word, rect, tokens.fonts, { ...spec, size });
      return rect;
    });
    return { texts, words, portrait, base: 0, room: body.w - w - 150, floor: 0 };
  }
  // One size for the whole sentence: the largest at which it fits on a line.
  const font = (word: string) => chooseFont(word, "display", 700, tokens.fonts);
  let size = 78;
  const widths = () => p.words.map((word) => measure(word, font(word), size) + 2);
  const gap = () => size * 0.62;
  const total = () => widths().reduce((a, b) => a + b, 0) + gap() * (n - 1);
  while (total() > body.w - 8 && size > 18) size -= 1;
  const spread = Math.min(size * 1.7, gap() + (body.w - 8 - total()) / Math.max(1, n - 1));
  const w = widths();
  const span = w.reduce((a, b) => a + b, 0) + spread * (n - 1);
  const floor = Math.min(150, body.h * 0.22);
  const h = Math.round(size * 1.5);
  const base = body.y + body.h - floor - h;
  let x = body.x + (body.w - span) / 2;
  const words = p.words.map((word, i): Rect => {
    const rect = { x, y: base, w: w[i]!, h };
    texts[`word${i}`] = boxed(word, rect, tokens.fonts, { ...spec, size, align: "center" });
    x += w[i]! + spread;
    return rect;
  });
  return { texts, words, portrait, base, room: base - body.y - 14, floor };
}

export const attentionArcs: ComponentDef<"attention_arcs"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, words, portrait, base, room, floor } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const times = queryTimes(props, ctx.actions ?? []);
    const { step, t } = playhead(times, nowMs(frame, ctx), props.msPerQuery);
    const query = props.queries[Math.max(0, step)]!;
    const before = props.queries[Math.max(0, step - 1)]!;
    const go = step < 0 ? 0 : phase(ctx, t, 0, 0.5);
    const weights = blendAttention(step > 0 ? before.weights : query.weights, query.weights, go);
    // The first look opens its arcs from nothing; later ones hand their light on.
    const open = step > 0 ? 1 : go;
    const { motion } = ctx.tokens;
    const mono = chooseFont("0", "mono", 600, ctx.tokens.fonts);
    const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    const eye = {
      x: mix(centre(words[before.word]!).x, centre(words[query.word]!).x, go),
      y: mix(centre(words[before.word]!).y, centre(words[query.word]!).y, go),
    };
    const strongest = Math.max(...weights);
    const longest = portrait
      ? Math.abs(words.at(-1)!.y - words[0]!.y)
      : centre(words.at(-1)!).x - centre(words[0]!).x;
    const wall = portrait ? words[0]!.x + words[0]!.w + 100 : 0;
    const tip = (i: number) => {
      const q = centre(words[i]!);
      return portrait ? { x: wall, y: q.y } : { x: q.x, y: base - 6 };
    };
    const from = portrait ? { x: wall, y: eye.y } : { x: eye.x, y: base - 6 };
    const box = words[query.word]!;
    const last = words[before.word]!;
    const plate = {
      x: mix(last.x, box.x, go) - 14,
      y: mix(last.y, box.y, go),
      width: mix(last.w, box.w, go) + 28,
      height: box.h,
    };
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          {weights
            .map((w, i) => ({ w, i }))
            .sort((a, b) => a.w - b.w)
            .map(({ w, i }) => {
              const to = tip(i);
              const far = portrait ? Math.abs(to.y - from.y) : Math.abs(to.x - from.x);
              const self = far < 4;
              const lift =
                Math.max(self ? 44 : 60, (far / longest) * room) * (portrait ? 1.25 : 1.3);
              const d = portrait
                ? `M${from.x} ${from.y - (self ? 14 : 0)}C${from.x + lift} ${from.y - (self ? 34 : 0)} ${to.x + lift} ${to.y + (self ? 34 : 0)} ${to.x} ${to.y + (self ? 14 : 0)}`
                : `M${from.x - (self ? 14 : 0)} ${from.y}C${from.x - (self ? 40 : 0)} ${from.y - lift} ${to.x + (self ? 40 : 0)} ${to.y - lift} ${to.x + (self ? 14 : 0)} ${to.y}`;
              const share = strongest ? w / strongest : 0;
              return (
                w > 0.004 && (
                  <Stroke
                    key={i}
                    ink={ink}
                    d={d}
                    color={share > 0.6 ? c.accent : share > 0.25 ? ink.alt : c.muted}
                    width={1.5 + w * 26}
                    lit={share}
                    opacity={(0.3 + 0.7 * share) * Math.min(1, open * 1.5)}
                    offset={1 - open}
                  />
                )
              );
            })}
          <rect
            {...plate}
            rx={Math.min(ctx.tokens.radius, 18)}
            fill={c.accent}
            opacity={step < 0 ? 0 : Math.min(1, open * 2)}
          />
          {weights.map((w, i) => {
            const q = tip(i);
            const r = words[i]!;
            const on = open * Math.min(1, enter(frame, ctx.fps, motion, i * 0.4));
            const share = strongest ? w / strongest : 0;
            const barW = Math.max(r.w * 0.9, 44);
            return (
              <g key={i}>
                <Halo
                  ink={ink}
                  x={q.x}
                  y={q.y}
                  r={6 + share * 6}
                  color={c.accent}
                  power={share * on * 0.7}
                />
                <circle
                  cx={q.x}
                  cy={q.y}
                  r={4 + share * 7}
                  fill={share > 0.6 ? c.accent : c.muted}
                  opacity={on}
                />
                {portrait ? (
                  <Mark
                    x={wall - 26}
                    y={q.y}
                    size={27}
                    font={mono}
                    anchor="end"
                    color={share > 0.6 ? c.accent : c.muted}
                    opacity={on}
                  >
                    {percent(w)}
                  </Mark>
                ) : (
                  <g opacity={on}>
                    <rect
                      x={q.x - barW / 2}
                      y={base + r.h + 12}
                      width={barW}
                      height={floor * 0.3}
                      fill={ink.tone("muted", 1)}
                    />
                    <rect
                      x={q.x - barW / 2}
                      y={base + r.h + 12}
                      width={barW * w}
                      height={floor * 0.3}
                      fill={share > 0.6 ? c.accent : ink.alt}
                    />
                    <Mark
                      x={q.x}
                      y={base + r.h + 12 + floor * 0.62}
                      size={Math.min(38, floor * 0.34)}
                      font={mono}
                      color={share > 0.6 ? c.accent : c.muted}
                    >
                      {percent(w)}
                    </Mark>
                  </g>
                )}
              </g>
            );
          })}
        </Drawing>
        {Object.entries(texts).map(([key, text]) => {
          const i = Number(/\d$/.exec(key)?.[0] ?? -1);
          const on = step >= 0 && i === (go > 0.5 ? query.word : before.word);
          const w = i >= 0 ? weights[i]! / (strongest || 1) : 1;
          return (
            <TextBlock
              key={key}
              t={text}
              color={on ? ink.onAccent : c.text}
              style={{
                ...riseStyle(enter(frame, ctx.fps, motion, Math.max(0, i) * 0.4), 18),
                ...(i >= 0 && !on && step >= 0 && enter(frame, ctx.fps, motion, i * 0.4) >= 1
                  ? { opacity: 0.55 + 0.45 * Math.min(1, w * 2) }
                  : {}),
              }}
            />
          );
        })}
      </>
    );
  },
};
