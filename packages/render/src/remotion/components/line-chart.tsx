import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { fitText, place, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, formatNumber, riseStyle, TextBlock } from "../ui";
import { chartFrame, niceTicks } from "./chart-frame";

type Props = ComponentProps["line_chart"];

const AXIS_SIZE = { portrait: 28, landscape: 26 };
const AXIS_MIN = 18;

function layout(props: Props, { stage, tokens, language }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const frame = chartFrame(stage, tokens, language, {
    title: props.title,
    source: props.source,
    unit: props.unit,
  });
  const texts: Record<string, PlacedText> = frame.texts;
  let area = frame.plot;
  const axisSize = portrait ? AXIS_SIZE.portrait : AXIS_SIZE.landscape;

  // Legend: one swatch and name per series, in a row above the plot.
  const swatch = 34;
  const legendW = area.w / props.series.length;
  let legendH = 0;
  props.series.forEach((s, i) => {
    const t = fitText(
      {
        text: s.name,
        role: "body",
        weight: 700,
        size: portrait ? 30 : 28,
        minSize: 20,
        maxLines: 2,
        lineHeight: 1.2,
      },
      legendW - swatch - 24,
      tokens.fonts,
    );
    texts[`legend${i}`] = place(t, {
      x: area.x + i * legendW + swatch,
      y: area.y,
      w: legendW - swatch - 24,
      h: t.height,
    });
    legendH = Math.max(legendH, t.height);
  });
  area = { ...area, y: area.y + legendH + 32, h: area.h - legendH - 32 };

  const values = props.series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 4);
  const suffix = props.unit === "%" ? "%" : "";
  const tickTexts = ticks.map((t) => `${formatNumber(t)}${suffix}`);
  const yLabelW = Math.min(
    area.w * 0.28,
    Math.max(
      ...tickTexts.map(
        (t) =>
          fitText(
            {
              text: t,
              role: "mono",
              weight: 500,
              size: axisSize,
              minSize: AXIS_MIN,
              maxLines: 1,
              lineHeight: 1.2,
            },
            area.w,
            tokens.fonts,
          ).width,
      ),
    ) + 8,
  );

  // X labels: show every k-th label, with k the smallest step at which every shown label fits its slot.
  const n = props.xLabels.length;
  const xLabelH = Math.round(axisSize * 1.25);
  const widestX = Math.max(
    ...props.xLabels.map(
      (l) =>
        fitText(
          {
            text: l,
            role: "mono",
            weight: 500,
            size: axisSize,
            minSize: AXIS_MIN,
            maxLines: 1,
            lineHeight: 1.2,
          },
          area.w,
          tokens.fonts,
        ).width,
    ),
  );
  const rightInset = Math.min(widestX / 2 + 4, area.w * 0.1);
  const plot: Rect = {
    x: area.x + yLabelW + 20,
    y: area.y + axisSize,
    w: area.w - yLabelW - 20 - rightInset,
    h: area.h - axisSize - xLabelH - 24,
  };
  const slot = plot.w / Math.max(1, n - 1);
  let step = 1;
  for (; step < n; step++) {
    const fitsAll = props.xLabels.every((label, i) => {
      if (i % step !== 0) return true;
      const t = fitText(
        {
          text: label,
          role: "mono",
          weight: 500,
          size: axisSize,
          minSize: AXIS_MIN,
          maxLines: 1,
          lineHeight: 1.2,
        },
        slot * step * 0.92,
        tokens.fonts,
      );
      return !t.overflow;
    });
    if (fitsAll) break;
  }
  const xs = props.xLabels.map((_, i) => plot.x + i * slot);
  props.xLabels.forEach((label, i) => {
    if (i % step !== 0) return;
    const w = Math.min(slot * step * 0.92, area.w);
    const t = fitText(
      {
        text: label,
        role: "mono",
        weight: 500,
        size: axisSize,
        minSize: AXIS_MIN,
        maxLines: 1,
        lineHeight: 1.2,
        align: "center",
      },
      w,
      tokens.fonts,
    );
    const x = Math.min(Math.max(xs[i]! - w / 2, area.x), area.x + area.w - w);
    texts[`x${i}`] = place(t, { x, y: plot.y + plot.h + 24, w, h: t.height });
  });

  const lo = ticks[0]!;
  const hi = ticks.at(-1)!;
  const yOf = (v: number) => plot.y + plot.h - ((v - lo) / (hi - lo || 1)) * plot.h;
  ticks.forEach((tick, i) => {
    const t = fitText(
      {
        text: tickTexts[i]!,
        role: "mono",
        weight: 500,
        size: axisSize,
        minSize: AXIS_MIN,
        maxLines: 1,
        lineHeight: 1.2,
        align: "right",
        tabular: true,
      },
      yLabelW,
      tokens.fonts,
    );
    texts[`y${i}`] = place(t, { x: area.x, y: yOf(tick) - t.height / 2, w: yLabelW, h: t.height });
  });

  const lines = props.series.map((s) => s.values.map((v, i) => ({ x: xs[i]!, y: yOf(v) })));
  return { texts, plot, grid: ticks.map(yOf), lines };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts, plot, grid, lines } = layout(props, ctx);
  const { colors, motion } = ctx.tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  const draw = enter(
    frame,
    ctx.fps,
    { ...motion, enterMs: Math.max(motion.enterMs * 3, 1400) },
    0,
    motion.enterMs,
  );
  const palette = [colors.accent, colors.accentAlt, colors.muted];
  return (
    <AbsoluteFill>
      <TextBlock t={texts.title!} color={colors.text} style={riseStyle(p(0))} />
      {texts.unit && <TextBlock t={texts.unit} color={colors.muted} style={riseStyle(p(1))} />}
      {props.series.map((_, i) => {
        const t = texts[`legend${i}`]!;
        return (
          <div key={i} style={{ opacity: p(i + 1) }}>
            <div
              style={{
                position: "absolute",
                left: t.rect.x - 34,
                top: t.rect.y + t.leading / 2 - 5,
                width: 22,
                height: 10,
                borderRadius: 5,
                background: palette[i],
              }}
            />
            <TextBlock t={t} color={colors.text} />
          </div>
        );
      })}
      <svg
        width={ctx.stage.width}
        height={ctx.stage.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {grid.map((y, i) => (
          <line
            key={i}
            x1={plot.x}
            x2={plot.x + plot.w}
            y1={y}
            y2={y}
            stroke={colors.text}
            strokeOpacity={i === 0 ? 0.35 : 0.12}
            strokeWidth={2}
          />
        ))}
        {lines.map((points, i) => {
          const d = points
            .map((pt, j) => `${j === 0 ? "M" : "L"}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
            .join(" ");
          const last = points.at(-1)!;
          return (
            <g key={i}>
              <path
                d={d}
                fill="none"
                stroke={palette[i]}
                strokeWidth={i === 0 ? 9 : 6}
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength={1}
                strokeDasharray="1 1"
                strokeDashoffset={1 - draw}
              />
              <circle
                cx={last.x}
                cy={last.y}
                r={i === 0 ? 14 : 10}
                fill={palette[i]}
                opacity={draw >= 0.98 ? 1 : 0}
              />
            </g>
          );
        })}
      </svg>
      {Object.entries(texts)
        .filter(([k]) => /^[xy]\d+$/.test(k))
        .map(([k, t]) => (
          <TextBlock key={k} t={t} color={colors.muted} style={{ opacity: p(2) }} />
        ))}
      {texts.source && (
        <TextBlock t={texts.source} color={colors.muted} style={{ opacity: p(3) }} />
      )}
    </AbsoluteFill>
  );
}

export const lineChart: ComponentDef<"line_chart"> = { layout, View };
