import { perceptronRun, perceptronTimes, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import type { Rect } from "../../layout/safe-area";
import type { PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import {
  boxed,
  Drawing,
  Halo,
  headed,
  knock,
  mix,
  nowMs,
  phase,
  playhead,
  Stroke,
  useInk,
} from "./ink";
import { partWords } from "./words";

type Props = ComponentProps["perceptron"];
/** The plot shows a little more than -1 to 1, so no point sits on its edge. */
const EDGE = 1.16;
const BARS = ["x", "y", "b"] as const;

function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens, language } = ctx;
  const portrait = stage.aspect === "9:16";
  const words = partWords(language);
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const side = portrait ? Math.min(body.w, body.h * 0.62) : Math.min(body.h, body.w * 0.5);
  const plot: Rect = portrait
    ? { x: body.x + (body.w - side) / 2, y: body.y, w: side, h: side }
    : { x: body.x + body.w * 0.02, y: body.y + (body.h - side) / 2, w: side, h: side };
  const panel: Rect = portrait
    ? { x: body.x, y: plot.y + side + 28, w: body.w, h: body.h - side - 28 }
    : { x: plot.x + side + 80, y: body.y, w: body.x + body.w - plot.x - side - 80, h: body.h };
  const col = portrait ? panel.w / 2 - 20 : panel.w;
  const legendH = portrait ? panel.h * 0.32 : Math.min(74, panel.h * 0.13);
  const legend = [0, 1].map((k) => {
    const row = portrait
      ? { x: panel.x + k * (col + 40), y: panel.y, w: col, h: legendH }
      : { x: panel.x, y: panel.y + k * legendH, w: panel.w, h: legendH };
    texts[`class${k}`] = boxed(
      p.classes[k]!,
      { ...row, x: row.x + 64, w: row.w - 64 },
      tokens.fonts,
      {
        role: "body",
        size: 40,
        minSize: 16,
        weight: 700,
        maxLines: 2,
        lineHeight: 1.05,
        keepWords: false,
      },
    );
    return row;
  });
  const statTop = panel.y + (portrait ? legendH + 6 : legendH * 2 + 14);
  const statH = portrait ? panel.h * 0.36 : panel.h * 0.27;
  const statW = portrait ? col : panel.w / 2 - 20;
  (["corrections", "misread"] as const).forEach((key, k) => {
    const x = panel.x + k * (statW + 40);
    texts[key] = boxed("00", { x, y: statTop, w: statW, h: statH * 0.64 }, tokens.fonts, {
      role: "display",
      size: 110,
      minSize: 34,
      weight: 800,
      lineHeight: 1,
      valign: "bottom",
      tabular: true,
    });
    texts[`${key}Name`] = boxed(
      words[key],
      { x, y: statTop + statH * 0.66, w: statW, h: statH * 0.34 },
      tokens.fonts,
      { role: "mono", size: 28, minSize: 16, weight: 500, valign: "top" },
    );
  });
  const verdictH = portrait ? panel.h * 0.26 : panel.h * 0.17;
  texts.verdict = boxed(
    perceptronRun(p).settled ? words.separated : words.notSeparated,
    {
      x: panel.x + 20,
      y: panel.y + panel.h - verdictH,
      w: (portrait ? panel.w : panel.w * 0.86) - 40,
      h: verdictH - 6,
    },
    tokens.fonts,
    { role: "display", size: 62, minSize: 24, weight: 800, lineHeight: 1.05 },
  );
  const barTop = statTop + statH + 18;
  const bars = portrait
    ? undefined
    : { x: panel.x, y: barTop, w: panel.w, h: panel.y + panel.h - verdictH - 26 - barTop };
  if (bars)
    BARS.forEach((name, k) => {
      texts[`bar${k}`] = boxed(
        name === "b" ? "b" : `w${k + 1}`,
        { x: bars.x, y: bars.y + (k * bars.h) / 3, w: 60, h: bars.h / 3 },
        tokens.fonts,
        { role: "mono", size: 30, minSize: 14, weight: 600 },
      );
    });
  return { texts, plot, legend, bars };
}

/** The part of the plot where the unit answers 1, as a polygon in plot units. */
function halfPlane(w0: number, w1: number, b: number): { x: number; y: number }[] {
  const corners = [
    { x: -EDGE, y: -EDGE },
    { x: EDGE, y: -EDGE },
    { x: EDGE, y: EDGE },
    { x: -EDGE, y: EDGE },
  ];
  const f = (q: { x: number; y: number }) => w0 * q.x + w1 * q.y + b;
  return corners.flatMap((q, i) => {
    const next = corners[(i + 1) % 4]!;
    const [a, z] = [f(q), f(next)];
    const cut = a / (a - z);
    return [
      ...(a >= 0 ? [q] : []),
      ...(a >= 0 !== z >= 0 ? [{ x: mix(q.x, next.x, cut), y: mix(q.y, next.y, cut) }] : []),
    ];
  });
}

export const perceptron: ComponentDef<"perceptron"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, plot, legend, bars } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const { states, settled } = perceptronRun(props);
    const times = perceptronTimes(props, ctx.actions ?? []);
    const { step, t } = playhead(times, nowMs(frame, ctx), props.msPerUpdate);
    const [from, to] = [states[Math.max(0, step)]!, states[Math.max(0, step + 1)]!];
    const go = step < 0 ? 0 : phase(ctx, t, 0.2, 0.8);
    const [w0, w1, b] = [
      mix(from.w[0], to.w[0], go),
      mix(from.w[1], to.w[1], go),
      mix(from.b, to.b, go),
    ];
    const state = go > 0.5 ? to : from;
    const endMs = times.at(-1)! + props.msPerUpdate;
    const over = nowMs(frame, ctx) >= endMs;
    const { motion } = ctx.tokens;
    const at = (q: { x: number; y: number }) => ({
      x: plot.x + ((q.x / EDGE + 1) / 2) * plot.w,
      y: plot.y + ((1 - q.y / EDGE) / 2) * plot.h,
    });
    const live = Math.abs(w0) + Math.abs(w1) + Math.abs(b) > 1e-9;
    const poly = live ? halfPlane(w0, w1, b) : [];
    const d = (qs: { x: number; y: number }[]) =>
      qs.length
        ? `M${qs
            .map(at)
            .map((q) => `${q.x} ${q.y}`)
            .join("L")}Z`
        : "";
    // The boundary is the edge of that polygon where the sum is zero.
    const line = poly.filter((q) => Math.abs(w0 * q.x + w1 * q.y + b) < 1e-6);
    const verdict = settled ? ink.good : ink.bad;
    const hit = knock(frame, ctx, endMs, 420);
    const shape = (label: number, x: number, y: number, r: number) =>
      label
        ? `M${x} ${y - r * 1.2}L${x + r * 1.2} ${y}L${x} ${y + r * 1.2}L${x - r * 1.2} ${y}Z`
        : `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
    const dot = Math.max(13, Math.min(26, 74 / Math.sqrt(props.points.length)));
    const biggest = Math.max(...states.flatMap((s) => [...s.w, s.b]).map(Math.abs), 1e-6);
    const seen = enter(frame, ctx.fps, motion);
    const v = texts.verdict!;
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          <g opacity={seen}>
            <rect x={plot.x} y={plot.y} width={plot.w} height={plot.h} fill={c.surface} />
            {live && (
              <>
                <path
                  d={`M${plot.x} ${plot.y}h${plot.w}v${plot.h}h${-plot.w}Z`}
                  fill={ink.tone("alt", 1)}
                />
                <path d={d(poly)} fill={c.surface} />
                <path d={d(poly)} fill={ink.tone("accent", 1)} />
              </>
            )}
            {[-1, -0.5, 0, 0.5, 1].map((k) => {
              const q = at({ x: k, y: k });
              return (
                <path
                  key={k}
                  d={`M${q.x} ${plot.y}v${plot.h}M${plot.x} ${q.y}h${plot.w}`}
                  stroke={c.muted}
                  strokeWidth={k === 0 ? 2.5 : 1.2}
                  opacity={k === 0 ? 0.65 : 0.28}
                />
              );
            })}
            <rect
              x={plot.x}
              y={plot.y}
              width={plot.w}
              height={plot.h}
              fill="none"
              stroke={c.text}
              strokeWidth={4}
            />
          </g>
          {line.length >= 2 && (
            <Stroke
              ink={ink}
              d={`M${at(line[0]!).x} ${at(line[0]!).y}L${at(line.at(-1)!).x} ${at(line.at(-1)!).y}`}
              color={over ? verdict : c.text}
              width={over ? 9 : 7}
              lit={0.8}
            />
          )}
          {props.points.map((q, i) => {
            const { x, y } = at(q);
            const p = enter(frame, ctx.fps, motion, i * 0.3, 120);
            const color = q.label ? c.accent : ink.alt;
            const wrong = live && state.wrong.includes(i);
            const blamed = step >= 0 && to.point === i && t < 1;
            return (
              <g key={i} opacity={p}>
                {blamed && <Halo ink={ink} x={x} y={y} r={dot * 1.25} color={color} />}
                <path
                  d={shape(q.label, x, y, dot * (0.5 + 0.5 * p))}
                  fill={color}
                  stroke={c.background}
                  strokeWidth={3}
                />
                {wrong && (
                  <circle
                    cx={x}
                    cy={y}
                    r={dot * 1.75}
                    fill="none"
                    stroke={ink.bad}
                    strokeWidth={4}
                    strokeDasharray="9 7"
                  />
                )}
              </g>
            );
          })}
          {legend.map((row, k) => (
            <path
              key={k}
              d={shape(k, row.x + 30, row.y + row.h / 2, 18)}
              fill={k ? c.accent : ink.alt}
              opacity={enter(frame, ctx.fps, motion, k + 1)}
            />
          ))}
          {bars &&
            [w0, w1, b].map((value, k) => {
              const y = bars.y + ((k + 0.5) * bars.h) / 3;
              const mid = bars.x + 70 + (bars.w - 70) / 2;
              const len = (value / biggest) * ((bars.w - 70) / 2 - 6);
              const h = Math.min(30, bars.h / 3 - 12);
              return (
                <g key={k} opacity={enter(frame, ctx.fps, motion, k + 3)}>
                  <rect
                    x={bars.x + 70}
                    y={y - h / 2}
                    width={bars.w - 70}
                    height={h}
                    fill={ink.tone("muted", 1)}
                  />
                  <rect
                    x={Math.min(mid, mid + len)}
                    y={y - h / 2}
                    width={Math.abs(len)}
                    height={h}
                    fill={value < 0 ? ink.alt : c.accent}
                  />
                  <path d={`M${mid} ${y - h / 2 - 5}v${h + 10}`} stroke={c.text} strokeWidth={3} />
                </g>
              );
            })}
          {over && (
            <g
              transform={`translate(${v.rect.x + v.width / 2} ${v.rect.y + v.rect.h / 2}) scale(${1 + hit * 0.25}) translate(${-(v.rect.x + v.width / 2)} ${-(v.rect.y + v.rect.h / 2)})`}
            >
              <rect
                x={v.rect.x - 20}
                y={v.rect.y - 4}
                width={v.width + 40}
                height={v.rect.h + 8}
                fill={c.background}
                stroke={verdict}
                strokeWidth={6}
              />
            </g>
          )}
        </Drawing>
        {Object.entries(texts).map(([key, text], i) => {
          if (key === "verdict" && !over) return null;
          return (
            <TextBlock
              key={key}
              t={text}
              lines={
                key === "corrections"
                  ? [String(go > 0.5 ? step + 1 : Math.max(0, step))]
                  : key === "misread"
                    ? [String(live ? state.wrong.length : props.points.length)]
                    : undefined
              }
              color={
                key === "verdict"
                  ? verdict
                  : key.endsWith("Name") || key.startsWith("bar")
                    ? c.muted
                    : key === "misread"
                      ? live && state.wrong.length === 0
                        ? ink.good
                        : ink.bad
                      : c.text
              }
              style={
                key === "verdict"
                  ? {
                      transform: `scale(${1 + hit * 0.25})`,
                      transformOrigin: `${v.width / 2}px 50%`,
                    }
                  : riseStyle(enter(frame, ctx.fps, motion, Math.min(i, 6)), 18)
              }
            />
          );
        })}
      </>
    );
  },
};
