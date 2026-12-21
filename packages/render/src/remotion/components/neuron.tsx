import { NEURON_FIRES, neuronResults, neuronTimes, type ComponentProps } from "@studio/core";
import { random, useCurrentFrame } from "remotion";
import type { Rect } from "../../layout/safe-area";
import { chooseFont, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { boxed, Drawing, Halo, headed, Mark, nowMs, phase, playhead, Stroke, useInk } from "./ink";
import { partWords } from "./words";

type Props = ComponentProps["neuron"];
const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens, language } = ctx;
  const portrait = stage.aspect === "9:16";
  const words = partWords(language);
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const n = p.inputs.length;
  const table: Rect = portrait
    ? { x: body.x, y: body.y + body.h * 0.62, w: body.w, h: body.h * 0.38 }
    : { x: body.x + body.w * 0.72, y: body.y, w: body.w * 0.28, h: body.h };
  const area: Rect = portrait ? { ...body, h: body.h * 0.58 } : { ...body, w: body.w * 0.68 };
  const r = Math.min(portrait ? 40 : 46, (area.h / n) * 0.3);
  const labelW = area.w * (portrait ? 0.22 : 0.2);
  const soma = {
    x: area.x + area.w * (portrait ? 0.62 : 0.6),
    y: area.y + area.h * 0.46,
    r: Math.min(area.h * 0.24, area.w * 0.145),
  };
  const nodes = p.inputs.map((input, i) => {
    const y = area.y + (area.h * (i + 0.5)) / n;
    const x = area.x + labelW + 22 + r;
    texts[`label${i}`] = boxed(
      input.label,
      { x: area.x, y: y - r * 1.2, w: labelW, h: r * 2.4 },
      tokens.fonts,
      {
        role: "body",
        size: 36,
        minSize: 16,
        weight: 600,
        maxLines: 3,
        lineHeight: 1.08,
        align: "right",
        keepWords: false,
      },
    );
    texts[`weight${i}`] = boxed(
      signed(input.weight),
      // On the side its wire bends away from.
      { x: x + r + 14, y: y > soma.y + 1 ? y + r - 34 : y - r - 6, w: 84, h: 40 },
      tokens.fonts,
      { role: "mono", size: 40, minSize: 18, weight: 700 },
    );
    return { x, y };
  });
  texts.sum = boxed(
    "−00",
    { x: soma.x - soma.r * 0.75, y: soma.y - soma.r * 0.56, w: soma.r * 1.5, h: soma.r * 1.12 },
    tokens.fonts,
    {
      role: "display",
      size: Math.floor(soma.r * 0.95),
      weight: 800,
      lineHeight: 1.05,
      align: "center",
    },
  );
  texts.threshold = boxed(
    `${words.threshold} ${p.threshold}`,
    {
      x: soma.x - soma.r * 1.7,
      y: soma.y + soma.r + 34,
      w: soma.r * 3.4,
      h: Math.min(50, area.y + area.h - soma.y - soma.r - 34),
    },
    tokens.fonts,
    { role: "mono", size: 32, minSize: 16, weight: 600, align: "center" },
  );
  const lamp = { x: area.x + area.w - r * 1.6 - 6, y: soma.y, r: r * 1.12 };
  const outW = Math.min(area.w * 0.24, 260);
  texts.output = boxed(
    p.output,
    {
      x: Math.min(lamp.x - outW / 2, area.x + area.w - outW),
      y: soma.y - lamp.r * 1.7 - 84,
      w: outW,
      h: 78,
    },
    tokens.fonts,
    {
      role: "display",
      size: 42,
      minSize: 18,
      weight: 700,
      maxLines: 2,
      lineHeight: 1.05,
      align: "center",
      valign: "bottom",
      keepWords: false,
    },
  );
  const twoUp = portrait && p.cases.length > 4;
  const rows = twoUp ? Math.ceil(p.cases.length / 2) : p.cases.length;
  const rowH = Math.min(118, table.h / rows);
  const top = table.y + (table.h - rowH * rows) / 2;
  const rowW = twoUp ? table.w / 2 - 14 : table.w;
  const cases = p.cases.map((_, i) => ({
    x: table.x + (twoUp ? Math.floor(i / rows) * (rowW + 28) : 0),
    y: top + (i % rows) * rowH,
    w: rowW,
    h: rowH - 10,
  }));
  return { texts, nodes, r, soma, lamp, cases };
}

export const neuron: ComponentDef<"neuron"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, nodes, r, soma, lamp, cases } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const results = neuronResults(props);
    const times = neuronTimes(props, ctx.actions ?? []);
    const { step, t } = playhead(times, nowMs(frame, ctx), props.msPerCase);
    const inputs = step < 0 ? undefined : props.cases[step];
    const arrive = phase(ctx, t, 0, NEURON_FIRES * 0.85);
    const known = step >= 0 && t >= NEURON_FIRES;
    const result = step < 0 ? undefined : results[step]!;
    const fires = known && result!.fires;
    const leave = fires ? phase(ctx, t, NEURON_FIRES, 0.8) : 0;
    const mono = chooseFont("0", "mono", 700, ctx.tokens.fonts);
    const { motion } = ctx.tokens;
    const wire = (n: { x: number; y: number }, x: number, y: number) =>
      `M${n.x + r} ${n.y}C${n.x + (x - n.x) * 0.5} ${n.y} ${x - (x - n.x) * 0.34} ${y} ${x} ${y}`;
    // A living outline: a circle pushed in and out by a few slow waves.
    const blob = Array.from({ length: 72 }, (_, i) => {
      const a = (i * Math.PI) / 36;
      const s = (ctx.seed ?? 0) % 7;
      const q =
        soma.r *
        (1 +
          0.035 * Math.sin(a * 3 + s) +
          0.028 * Math.sin(a * 5 - s * 2) +
          0.012 * Math.sin(frame / 14 + a * 2));
      return `${soma.x + q * Math.cos(a)} ${soma.y + q * Math.sin(a)}`;
    }).join("L");
    const share = known ? 1 : arrive;
    const need = Math.max(1, Math.abs(props.threshold));
    const fill = result ? Math.max(0, Math.min(1, (result.sum * share) / need)) : 0;
    const clip = `soma-${ctx.stage.aspect}-${Math.round(soma.x)}-${ctx.seed ?? 0}`;
    const color = fires ? ink.alt : c.accent;
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          {nodes.map((n, i) => {
            const w = props.inputs[i]!.weight;
            const live = inputs?.[i] === 1;
            const drawn = enter(frame, ctx.fps, motion, i, 100);
            const y = soma.y + (i - (nodes.length - 1) / 2) * soma.r * 0.42;
            const x = soma.x - Math.sqrt(Math.max(0, soma.r ** 2 - (y - soma.y) ** 2)) - 6;
            const d = wire(n, x, y);
            const tint = w < 0 ? ink.bad : c.accent;
            const width = 4 + Math.abs(w) * 3;
            // Small twigs, so the wire reads as a dendrite.
            const twigs = [0.42, 0.62].map((k, j) => {
              const lift = (random(`${ctx.seed ?? 0}/t${i}${j}`) > 0.5 ? -1 : 1) * (26 + j * 8);
              const bx = n.x + (x - n.x) * k;
              const by = n.y + (y - n.y) * (k ** 2 * (3 - 2 * k));
              return `M${bx} ${by}q18 ${lift * 0.2} 34 ${lift}`;
            });
            return (
              <g key={i}>
                {ink.hand === "print" && (
                  <path
                    d={twigs.join("")}
                    fill="none"
                    stroke={c.muted}
                    strokeWidth={2.5}
                    opacity={drawn}
                  />
                )}
                <Stroke
                  ink={ink}
                  d={d}
                  color={c.muted}
                  width={width}
                  lit={0}
                  opacity={0.55}
                  offset={1 - drawn}
                />
                {live && (
                  <Stroke
                    ink={ink}
                    d={d}
                    color={tint}
                    width={width}
                    lit={0.9}
                    offset={1 - arrive}
                    opacity={1 - phase(ctx, t, 0.75, 1) * 0.5}
                  />
                )}
                {/* A flat end holds the unit back; a round one urges it on. */}
                {w < 0 ? (
                  <path d={`M${x} ${y - 16}v32`} stroke={ink.bad} strokeWidth={7} opacity={drawn} />
                ) : (
                  <circle
                    cx={x}
                    cy={y}
                    r={8}
                    fill={live && arrive >= 1 ? tint : c.muted}
                    opacity={drawn}
                  />
                )}
                {live && <Halo ink={ink} x={n.x} y={n.y} r={r} color={tint} power={0.6} />}
                <g opacity={drawn}>
                  <circle
                    cx={n.x}
                    cy={n.y}
                    r={r}
                    fill={live ? tint : c.surface}
                    stroke={live ? tint : c.text}
                    strokeWidth={4}
                  />
                  <Mark
                    x={n.x}
                    y={n.y}
                    size={r * 1.05}
                    font={mono}
                    color={live ? (w < 0 ? c.background : ink.onAccent) : c.text}
                  >
                    {inputs ? String(inputs[i]) : "0"}
                  </Mark>
                </g>
              </g>
            );
          })}
          <Stroke
            ink={ink}
            d={`M${soma.x + soma.r} ${soma.y}H${lamp.x - lamp.r}`}
            color={c.muted}
            width={12}
            lit={0}
            opacity={0.55}
            offset={1 - enter(frame, ctx.fps, motion, 2, 200)}
          />
          {fires && (
            <Stroke
              ink={ink}
              d={`M${soma.x + soma.r} ${soma.y}H${lamp.x - lamp.r}`}
              color={ink.alt}
              width={12}
              offset={1 - leave}
            />
          )}
          {/* Fatty sleeves along the axon. */}
          {Array.from({ length: 3 }, (_, i) => {
            const span = lamp.x - lamp.r - soma.x - soma.r;
            const w = span * 0.2;
            const x = soma.x + soma.r + span * (0.14 + i * 0.28);
            return (
              span > 90 && (
                <g key={i} opacity={enter(frame, ctx.fps, motion, 3 + i)}>
                  <rect x={x} y={soma.y - 15} width={w} height={30} rx={15} fill={c.background} />
                  <rect
                    x={x}
                    y={soma.y - 15}
                    width={w}
                    height={30}
                    rx={15}
                    fill={ink.tone(leave > 0.2 + i * 0.25 ? "alt" : "muted", 2)}
                    stroke={leave > 0.2 + i * 0.25 ? ink.alt : c.text}
                    strokeWidth={3}
                  />
                </g>
              )
            );
          })}
          <Halo
            ink={ink}
            x={soma.x}
            y={soma.y}
            r={soma.r}
            color={color}
            power={fires ? 1 - phase(ctx, t, 0.7, 1) * 0.6 : 0}
          />
          <clipPath id={clip}>
            <path d={`M${blob}Z`} />
          </clipPath>
          <path d={`M${blob}Z`} fill={c.background} />
          <g clipPath={`url(#${clip})`}>
            <rect
              x={soma.x - soma.r * 1.2}
              y={soma.y - soma.r * 1.2}
              width={soma.r * 2.4}
              height={soma.r * 2.4}
              fill={ink.tone("muted", 1)}
            />
            {/* It fills as the inputs add up. Full means the threshold is met. */}
            <rect
              x={soma.x - soma.r * 1.2}
              y={soma.y + soma.r * 1.08 - fill * soma.r * 2.16}
              width={soma.r * 2.4}
              height={soma.r * 2.4}
              fill={ink.tone(fires ? "alt" : "accent", 3)}
            />
          </g>
          <path d={`M${blob}Z`} fill="none" stroke={fires ? ink.alt : c.text} strokeWidth={6} />
          <circle
            cx={soma.x}
            cy={soma.y}
            r={soma.r * 0.6}
            fill={c.background}
            stroke={c.muted}
            strokeWidth={2.5}
          />
          <Halo ink={ink} x={lamp.x} y={lamp.y} r={lamp.r} color={ink.alt} power={leave} />
          <circle
            cx={lamp.x}
            cy={lamp.y}
            r={lamp.r}
            fill={leave >= 1 ? ink.alt : c.surface}
            stroke={leave >= 1 ? ink.alt : c.text}
            strokeWidth={4}
          />
          <Mark
            x={lamp.x}
            y={lamp.y}
            size={lamp.r}
            font={mono}
            color={leave >= 1 ? ink.onAlt : c.text}
          >
            {leave >= 1 ? "1" : "0"}
          </Mark>
          {cases.map((row, i) => {
            const seen = i < step || (i === step && known);
            const on = i === step;
            const bits = props.cases[i]!;
            const cell = Math.min(row.h * 0.92, (row.w * 0.6) / bits.length);
            const y = row.y + row.h / 2;
            const size = Math.min(cell * 0.62, 42);
            return (
              <g
                key={i}
                opacity={
                  enter(frame, ctx.fps, motion, i * 0.7, 200) * (step >= 0 && i > step ? 0.5 : 1)
                }
              >
                <rect
                  x={row.x}
                  y={row.y}
                  width={row.w}
                  height={row.h}
                  rx={Math.min(ctx.tokens.radius, row.h / 3)}
                  fill={on ? ink.tone("accent", 1) : c.surface}
                  stroke={on ? c.accent : c.muted}
                  strokeWidth={on ? 4 : 2}
                />
                {bits.map((bit, k) => (
                  <Mark
                    key={k}
                    x={row.x + 14 + (k + 0.5) * cell}
                    y={y}
                    size={size}
                    font={mono}
                    color={bit ? c.text : c.muted}
                  >
                    {String(bit)}
                  </Mark>
                ))}
                <path
                  d={`M${row.x + row.w * 0.68} ${y}h${row.w * 0.09}m-9 -8l9 8l-9 8`}
                  fill="none"
                  stroke={c.muted}
                  strokeWidth={3}
                />
                <circle
                  cx={row.x + row.w * 0.88}
                  cy={y}
                  r={Math.min(row.h * 0.32, 24)}
                  fill={seen && results[i]!.fires ? ink.alt : c.background}
                  stroke={seen ? (results[i]!.fires ? ink.alt : c.text) : c.muted}
                  strokeWidth={3}
                  strokeDasharray={seen ? undefined : "4 6"}
                />
                {seen && (
                  <Mark
                    x={row.x + row.w * 0.88}
                    y={y}
                    size={Math.min(row.h * 0.4, 30)}
                    font={mono}
                    color={results[i]!.fires ? ink.onAlt : c.text}
                  >
                    {results[i]!.fires ? "1" : "0"}
                  </Mark>
                )}
              </g>
            );
          })}
        </Drawing>
        {Object.entries(texts).map(([key, text]) => {
          const i = Number(/\d$/.exec(key)?.[0] ?? 0);
          const sum = result && arrive >= 1 ? result.sum : 0;
          return (
            <TextBlock
              key={key}
              t={text}
              lines={key === "sum" ? [String(sum).replace("-", "−")] : undefined}
              color={
                key.startsWith("weight")
                  ? props.inputs[i]!.weight < 0
                    ? ink.bad
                    : c.muted
                  : key === "threshold"
                    ? c.muted
                    : key === "sum" && fires
                      ? ink.alt
                      : c.text
              }
              style={riseStyle(enter(frame, ctx.fps, motion, i), 0)}
            />
          );
        })}
      </>
    );
  },
};
