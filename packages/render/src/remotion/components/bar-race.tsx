import { raceTimes, ranksIn, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import type { PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { formatNumber, labels, riseStyle, TextBlock } from "../ui";
import { boxed, Drawing, headed, mix, nowMs, phase, playhead, Stroke, useInk } from "./ink";

type Props = ComponentProps["bar_race"];

/** As many decimals as the figures themselves carry, so a bar never claims more than its source. */
const decimalsOf = (p: Props) =>
  Math.min(
    2,
    Math.max(
      ...p.series.flatMap((s) => s.values.map((v) => (String(v).split(".")[1] ?? "").length)),
    ),
  );

function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens, language } = ctx;
  const portrait = stage.aspect === "9:16";
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const n = p.series.length;
  const foot = p.source || p.unit ? 46 : 0;
  const small = { role: "mono", size: 27, minSize: 16, weight: 500 } as const;
  const yearH = portrait ? Math.min(170, body.h * 0.18) : Math.min(200, body.h * 0.3);
  const plot = {
    x: body.x,
    y: body.y,
    w: body.w,
    h: body.h - foot - (portrait ? yearH + 10 : 0),
  };
  const rowH = Math.min(plot.h / n, portrait ? 128 : 112);
  const labelW = portrait ? plot.w : plot.w * 0.2;
  const valueW = portrait ? 220 : 240;
  const places = ranksIn(p, 0);
  const widest = formatNumber(Math.max(...p.series.flatMap((s) => s.values)));
  // Every bar is laid out in its first place. The View moves it as it overtakes.
  p.series.forEach((s, i) => {
    const y = plot.y + places[i]! * rowH;
    texts[`name${i}`] = boxed(
      s.name,
      portrait
        ? { x: plot.x, y, w: plot.w * 0.7, h: rowH * 0.42 }
        : { x: plot.x, y: y + 4, w: labelW - 20, h: rowH - 12 },
      tokens.fonts,
      {
        role: "body",
        size: 40,
        minSize: 15,
        weight: 700,
        maxLines: portrait ? 1 : 2,
        lineHeight: 1.08,
        align: portrait ? "left" : "right",
        keepWords: false,
        valign: portrait ? "bottom" : "center",
      },
    );
    texts[`value${i}`] = boxed(
      widest,
      portrait
        ? { x: plot.x + plot.w - valueW, y, w: valueW, h: rowH * 0.42 }
        : { x: plot.x + plot.w - valueW, y: y + 4, w: valueW, h: rowH - 12 },
      tokens.fonts,
      {
        role: "display",
        size: 46,
        minSize: 15,
        weight: 800,
        lineHeight: 1.05,
        align: portrait ? "right" : "left",
        tabular: true,
        valign: portrait ? "bottom" : "center",
      },
    );
  });
  const bars = {
    x: plot.x + (portrait ? 0 : labelW),
    w: portrait ? plot.w : plot.w - labelW - valueW - 24,
    h: portrait ? rowH * 0.42 : rowH * 0.68,
    dy: portrait ? rowH * 0.46 : (rowH - 4 - rowH * 0.68) / 2,
  };
  const footY = body.y + body.h - 38;
  if (p.unit)
    texts.unit = boxed(
      labels(language).unit(p.unit),
      { x: body.x, y: footY, w: body.w * 0.4, h: 38 },
      tokens.fonts,
      small,
    );
  if (p.source)
    texts.source = boxed(
      `${labels(language).source}: ${p.source}`,
      { x: body.x + body.w * 0.42, y: footY, w: body.w * 0.58, h: 38 },
      tokens.fonts,
      { ...small, align: "right" },
    );
  const yearBox = portrait
    ? { x: body.x, y: plot.y + plot.h + 10, w: body.w, h: yearH }
    : { x: body.x + body.w - 520, y: plot.y + plot.h - yearH, w: 520, h: yearH };
  const year = boxed("0000", yearBox, tokens.fonts, {
    role: "display",
    size: portrait ? 180 : 210,
    minSize: 60,
    weight: 800,
    lineHeight: 1,
    align: "right",
    tabular: true,
  });
  return { texts, year, plot, bars, rowH, portrait };
}

export const barRace: ComponentDef<"bar_race"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, year, plot, bars, rowH, portrait } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const times = raceTimes(props, ctx.actions ?? []);
    const { step, t } = playhead(times, nowMs(frame, ctx), props.msPerYear);
    const from = Math.max(0, step);
    const to = Math.max(0, step + 1);
    const go = step < 0 ? 0 : t;
    const { motion } = ctx.tokens;
    // Bars change places in the middle of the year, over a third of it.
    const swap = phase(ctx, go, 0.32, 0.72);
    const [was, will, first] = [ranksIn(props, from), ranksIn(props, to), ranksIn(props, 0)];
    const values = props.series.map((s) => mix(s.values[from]!, s.values[to]!, go));
    // The scale follows the leader, so the race always fills the frame.
    const top = Math.max(...values, 1e-9);
    const decimals = decimalsOf(props);
    const anyHero = props.series.some((s) => s.highlight);
    const lead = values.indexOf(Math.max(...values));
    const year2 = Math.round(mix(props.years[from]!, props.years[to]!, go));
    const progress = (year2 - props.years[0]!) / Math.max(1, props.years.at(-1)! - props.years[0]!);
    // Behind the bars on a wide frame, so it must stay faint there.
    return (
      <>
        <TextBlock
          t={year}
          lines={[String(year2)]}
          color={portrait ? c.accent : c.muted}
          style={{ opacity: (portrait ? 1 : 0.3) * enter(frame, ctx.fps, motion, 1) }}
        />
        <Drawing stage={ctx.stage} ink={ink}>
          {!portrait && (
            <path
              d={`M${bars.x} ${plot.y}v${rowH * props.series.length}`}
              stroke={c.text}
              strokeWidth={4}
              opacity={enter(frame, ctx.fps, motion)}
            />
          )}
          {props.series.map((s, i) => {
            const y = plot.y + mix(was[i]!, will[i]!, swap) * rowH + bars.dy;
            const p = enter(frame, ctx.fps, motion, first[i]! + 1);
            const w = Math.max(3, (values[i]! / top) * bars.w * p);
            const hero = anyHero ? s.highlight : i === lead;
            return (
              <g key={i} opacity={Math.min(1, p * 2)}>
                <rect
                  x={bars.x}
                  y={y}
                  width={w}
                  height={bars.h}
                  rx={Math.min(ctx.tokens.radius, bars.h / 3)}
                  fill={c.surface}
                />
                <rect
                  x={bars.x}
                  y={y}
                  width={w}
                  height={bars.h}
                  rx={Math.min(ctx.tokens.radius, bars.h / 3)}
                  fill={hero ? c.accent : ink.tone(i % 2 ? "alt" : "text", 2)}
                  stroke={hero ? c.accent : i % 2 ? ink.alt : c.text}
                  strokeWidth={2.5}
                />
              </g>
            );
          })}
          {portrait && (
            <g opacity={enter(frame, ctx.fps, motion, 2)}>
              <path
                d={`M${plot.x} ${year.rect.y + year.rect.h / 2}h${plot.w * 0.42}`}
                stroke={c.muted}
                strokeWidth={4}
              />
              <Stroke
                ink={ink}
                d={`M${plot.x} ${year.rect.y + year.rect.h / 2}h${Math.max(1, plot.w * 0.42 * progress)}`}
                color={c.accent}
                width={9}
                lit={0.5}
              />
            </g>
          )}
        </Drawing>
        {Object.entries(texts).map(([key, text]) => {
          const series = /^(name|value)(\d)$/.exec(key);
          if (!series)
            return (
              <TextBlock
                key={key}
                t={text}
                color={key === "title" ? c.text : c.muted}
                style={riseStyle(enter(frame, ctx.fps, motion), 20)}
              />
            );
          const i = Number(series[2]);
          const p = enter(frame, ctx.fps, motion, first[i]! + 1);
          const dy = (mix(was[i]!, will[i]!, swap) - first[i]!) * rowH;
          const hero = anyHero ? props.series[i]!.highlight : i === lead;
          const value = series[1] === "value";
          const dx = value && !portrait ? -(1 - values[i]! / top) * bars.w - 4 : 0;
          return (
            <TextBlock
              key={key}
              t={text}
              lines={value ? [formatNumber(Number((values[i]! * p).toFixed(decimals)))] : undefined}
              color={hero && value ? c.accent : c.text}
              style={{ opacity: Math.min(1, p * 1.5), transform: `translate(${dx}px, ${dy}px)` }}
            />
          );
        })}
      </>
    );
  },
};
