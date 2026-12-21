import { AbsoluteFill, useCurrentFrame } from "remotion";
import { evolvePath } from "@remotion/paths";
import { area as d3Area, curveMonotoneX, line as d3Line } from "d3-shape";
import type { ComponentProps } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { fitText, place, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { between, enter, landPop, msToFrames, sceneFrame, spokenAt } from "../motion";
import { formatNumber, inkOn, riseStyle, TextBlock } from "../ui";
import { chartFrame, CHART_TEXT_MIN, niceTicks } from "./chart-frame";

type Props = ComponentProps["line_chart"];

const axisSpec = (
  text: string,
  size: number,
  min: number,
  align: "left" | "center" | "right" = "left",
) => ({
  text,
  role: "body" as const,
  weight: 500,
  size,
  minSize: min,
  maxLines: 1,
  lineHeight: 1.2,
  align,
  tabular: true,
});

function layout(props: Props, { stage, tokens, language }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const axisSize = portrait ? 30 : 26;
  const axisMin = portrait ? CHART_TEXT_MIN.portrait : CHART_TEXT_MIN.landscape;
  const frame = chartFrame(stage, tokens, language, {
    title: props.title,
    source: props.source,
    unit: props.unit,
  });
  const texts: Record<string, PlacedText> = frame.texts;
  let region = frame.plot;

  // Legend, only when there is more than one series: a swatch and name per series in a row.
  const swatch = 36;
  if (props.series.length > 1) {
    // A row per series name in 16:9; in 9:16, two to a row, so long names still fit.
    const cols = portrait ? Math.min(2, props.series.length) : props.series.length;
    const legendW = region.w / cols;
    const rowHeights: number[] = [];
    props.series.forEach((s, i) => {
      const t = fitText(
        {
          text: s.name,
          role: "body",
          weight: 600,
          size: portrait ? 32 : 28,
          minSize: axisMin,
          maxLines: 2,
          lineHeight: 1.2,
        },
        legendW - swatch - 24,
        tokens.fonts,
      );
      const row = Math.floor(i / cols);
      const top = region.y + rowHeights.slice(0, row).reduce((a, b) => a + b + 16, 0);
      texts[`legend${i}`] = place(t, {
        x: region.x + (i % cols) * legendW + swatch,
        y: top,
        w: legendW - swatch - 24,
        h: t.height,
      });
      rowHeights[row] = Math.max(rowHeights[row] ?? 0, t.height);
    });
    const legendH = rowHeights.reduce((a, b) => a + b, 0) + 16 * (rowHeights.length - 1);
    region = { ...region, y: region.y + legendH + 36, h: region.h - legendH - 36 };
  }

  const values = props.series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 4);
  const suffix = props.unit === "%" ? "%" : "";
  const tickTexts = ticks.map((t) => `${formatNumber(t)}${suffix}`);
  const yLabelW = Math.min(
    region.w * 0.26,
    Math.max(
      ...tickTexts.map(
        (t) => fitText(axisSpec(t, axisSize, axisMin), region.w, tokens.fonts).width,
      ),
    ) + 8,
  );

  // The last value of the hero series is labelled at the line's end, so leave room on the right.
  const hero = props.series[0]!;
  const endText = `${formatNumber(hero.values.at(-1)!)}${suffix}`;
  const endLabel = fitText(
    { ...axisSpec(endText, portrait ? 44 : 38, axisMin), role: "display", weight: 800 },
    region.w * 0.3,
    tokens.fonts,
  );

  const n = props.xLabels.length;
  const xLabelH = Math.round(axisSize * 1.25);
  const widestX = Math.max(
    ...props.xLabels.map(
      (l) => fitText(axisSpec(l, axisSize, axisMin), region.w, tokens.fonts).width,
    ),
  );
  const rightInset = Math.min(Math.max(widestX / 2 + 4, endLabel.width * 0.55), region.w * 0.22);
  const plot: Rect = {
    x: region.x + yLabelW + 20,
    y: region.y + endLabel.height + 12,
    w: region.w - yLabelW - 20 - rightInset,
    h: region.h - endLabel.height - 12 - xLabelH - 24,
  };
  const slot = plot.w / Math.max(1, n - 1);
  // Show every k-th x label, with k the smallest step at which every shown label fits its slot.
  let step = 1;
  for (; step < n; step++) {
    const fitsAll = props.xLabels.every(
      (label, i) =>
        i % step !== 0 ||
        !fitText(axisSpec(label, axisSize, axisMin), slot * step * 0.92, tokens.fonts).overflow,
    );
    if (fitsAll) break;
  }
  const xs = props.xLabels.map((_, i) => plot.x + i * slot);
  props.xLabels.forEach((label, i) => {
    if (i % step !== 0) return;
    const w = Math.min(slot * step * 0.92, region.w);
    const t = fitText(axisSpec(label, axisSize, axisMin, "center"), w, tokens.fonts);
    const x = Math.min(Math.max(xs[i]! - w / 2, region.x), region.x + region.w - w);
    texts[`x${i}`] = place(t, { x, y: plot.y + plot.h + 22, w, h: t.height });
  });

  const lo = ticks[0]!;
  const hi = ticks.at(-1)!;
  const yOf = (v: number) => plot.y + plot.h - ((v - lo) / (hi - lo || 1)) * plot.h;
  ticks.forEach((tick, i) => {
    const t = fitText(axisSpec(tickTexts[i]!, axisSize, axisMin, "right"), yLabelW, tokens.fonts);
    texts[`y${i}`] = place(t, {
      x: region.x,
      y: Math.max(region.y, yOf(tick) - t.height / 2),
      w: yLabelW,
      h: t.height,
    });
  });

  const lines = props.series.map((s) => s.values.map((v, i) => ({ x: xs[i]!, y: yOf(v) })));
  const last = lines[0]!.at(-1)!;
  const endX = Math.min(last.x - endLabel.width / 2, region.x + region.w - endLabel.width);
  texts.end = place(endLabel, {
    x: Math.max(region.x, endX),
    y: Math.max(region.y, last.y - endLabel.height - 16),
    w: endLabel.width + 1,
    h: endLabel.height,
  });

  let annotation: { x: number; y: number } | null = null;
  if (props.annotation) {
    const at = lines[0]![props.annotation.at]!;
    const t = fitText(
      {
        text: props.annotation.text,
        role: "body",
        weight: 700,
        size: portrait ? 32 : 28,
        minSize: axisMin,
        maxLines: 2,
        lineHeight: 1.2,
        align: "center",
      },
      Math.min(region.w * (portrait ? 0.62 : 0.34), 520),
      tokens.fonts,
    );
    const w = t.width + 40;
    const h = t.height + 20;
    // Above the point when there is room, else below it.
    const above = at.y - plot.y > h + 48;
    const y = above ? at.y - 48 - h : Math.min(at.y + 48, plot.y + plot.h - h);
    const x = Math.min(Math.max(at.x - w / 2, region.x), region.x + region.w - w);
    texts.annotation = place(t, { x: x + 20, y: y + 10, w: t.width, h: t.height });
    annotation = at;
  }
  return { texts, plot, grid: ticks.map(yOf), lines, annotation };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, plot, grid, lines, annotation } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  // Readable order: axes, then the other series, then the hero series, landing on its last value.
  const axesIn = p(1);
  const others = lines.length - 1;
  const contextEnd = motion.enterMs + (others > 0 ? 900 : 0);
  const heroValue = props.series[0]!.values.at(-1)!;
  const said = spokenAt(ctx, formatNumber(heroValue));
  const heroEnd = Math.max(contextEnd + 1100, said ?? contextEnd + 1500);
  const heroStart = Math.max(contextEnd - 200, heroEnd - 1800);
  const palette = [colors.accent, colors.accentAlt, colors.muted];
  const make = d3Line<{ x: number; y: number }>()
    .x((d) => d.x)
    .y((d) => d.y)
    .curve(curveMonotoneX);
  const fill = d3Area<{ x: number; y: number }>()
    .x((d) => d.x)
    .y0(plot.y + plot.h)
    .y1((d) => d.y)
    .curve(curveMonotoneX);
  const heroDraw = between(frame, fps, motion, heroStart, heroEnd);
  const landed = frame >= msToFrames(heroEnd, fps);
  const pop = landPop(frame, fps, heroEnd, 0.4);
  const annotationIn = enter(frame, fps, motion, 0, heroEnd + 150);
  const gradientId = `area-${props.title.length}-${lines[0]!.length}`;
  return (
    <AbsoluteFill>
      <TextBlock t={texts.title!} color={colors.text} reveal={(i) => p(i)} />
      {texts.unit && <TextBlock t={texts.unit} color={colors.muted} style={riseStyle(p(1))} />}
      {props.series.length > 1 &&
        props.series.map((_, i) => {
          const t = texts[`legend${i}`]!;
          return (
            <div key={i} style={{ opacity: p(i + 1) }}>
              <div
                style={{
                  position: "absolute",
                  left: t.rect.x - 36,
                  top: t.rect.y + t.leading / 2 - 5,
                  width: 24,
                  height: 10,
                  borderRadius: 5,
                  background: palette[i],
                }}
              />
              <TextBlock t={t} color={i === 0 ? colors.text : colors.muted} />
            </div>
          );
        })}
      <svg
        width={ctx.stage.width}
        height={ctx.stage.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={colors.accent} stopOpacity={0.28} />
            <stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
          </linearGradient>
          <clipPath id={`${gradientId}-clip`}>
            <rect
              x={plot.x - 20}
              y={plot.y - 200}
              width={(plot.w + 40) * heroDraw}
              height={plot.h + 400}
            />
          </clipPath>
        </defs>
        {grid.map((y, i) => (
          <line
            key={i}
            x1={plot.x}
            x2={plot.x + plot.w * axesIn}
            y1={y}
            y2={y}
            stroke={colors.text}
            strokeOpacity={i === 0 ? 0.4 : 0.12}
            strokeWidth={i === 0 ? 3 : 2}
          />
        ))}
        {lines
          .map((points, i) => ({ points, i }))
          .slice(1)
          .map(({ points, i }) => {
            const d = make(points) ?? "";
            const draw = between(
              frame,
              fps,
              motion,
              motion.enterMs * 0.6 + (i - 1) * 250,
              contextEnd + (i - 1) * 250,
            );
            const evolved = evolvePath(draw, d);
            return (
              <path
                key={i}
                d={d}
                fill="none"
                stroke={palette[i]}
                strokeOpacity={0.8}
                strokeWidth={6}
                strokeLinecap="round"
                strokeDasharray={evolved.strokeDasharray}
                strokeDashoffset={evolved.strokeDashoffset}
              />
            );
          })}
        <path
          d={fill(lines[0]!) ?? ""}
          fill={`url(#${gradientId})`}
          clipPath={`url(#${gradientId}-clip)`}
        />
        {(() => {
          const d = make(lines[0]!) ?? "";
          const evolved = evolvePath(heroDraw, d);
          const last = lines[0]!.at(-1)!;
          return (
            <>
              <path
                d={d}
                fill="none"
                stroke={palette[0]}
                strokeWidth={10}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={evolved.strokeDasharray}
                strokeDashoffset={evolved.strokeDashoffset}
              />
              {landed && (
                <>
                  <circle
                    cx={last.x}
                    cy={last.y}
                    r={26 * pop}
                    fill={colors.accent}
                    fillOpacity={0.25}
                  />
                  <circle
                    cx={last.x}
                    cy={last.y}
                    r={14}
                    fill={colors.accent}
                    stroke={colors.background}
                    strokeWidth={5}
                  />
                </>
              )}
            </>
          );
        })()}
        {annotation && (
          <g opacity={annotationIn}>
            <line
              x1={annotation.x}
              x2={annotation.x}
              y1={plot.y}
              y2={plot.y + plot.h}
              stroke={colors.text}
              strokeOpacity={0.5}
              strokeWidth={3}
              strokeDasharray="10 10"
            />
            <circle
              cx={annotation.x}
              cy={annotation.y}
              r={13}
              fill={colors.text}
              stroke={colors.background}
              strokeWidth={5}
            />
          </g>
        )}
      </svg>
      {Object.entries(texts)
        .filter(([k]) => /^[xy]\d+$/.test(k))
        .map(([k, t]) => (
          <TextBlock key={k} t={t} color={colors.muted} style={{ opacity: axesIn }} />
        ))}
      <TextBlock
        t={texts.end!}
        color={colors.accent}
        style={riseStyle(landed ? enter(frame, fps, motion, 0, heroEnd - 60) : 0, 10)}
      />
      {texts.annotation && (
        <div
          style={{ opacity: annotationIn, transform: `translateY(${(1 - annotationIn) * 10}px)` }}
        >
          <div
            style={{
              position: "absolute",
              left: texts.annotation.rect.x - 20,
              top: texts.annotation.rect.y - 10,
              width: texts.annotation.rect.w + 40,
              height: texts.annotation.rect.h + 20,
              borderRadius: Math.min(tokens.radius, 14),
              background: colors.text,
            }}
          />
          <TextBlock t={texts.annotation} color={inkOn(colors.text)} />
        </div>
      )}
      {texts.source && (
        <TextBlock t={texts.source} color={colors.muted} style={{ opacity: p(3) }} />
      )}
    </AbsoluteFill>
  );
}

export const lineChart: ComponentDef<"line_chart"> = { layout, View };
