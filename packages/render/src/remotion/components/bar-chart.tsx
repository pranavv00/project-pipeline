import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { fitText, place, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, formatNumber, riseStyle, TextBlock } from "../ui";
import { chartFrame } from "./chart-frame";

type Props = ComponentProps["bar_chart"];

/** "%" reads best on each value; any longer unit goes under the title once. */
const valueText = (value: number, unit?: string) =>
  `${formatNumber(value)}${unit === "%" ? "%" : ""}`;

function layout(props: Props, { stage, tokens, language }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const frame = chartFrame(stage, tokens, language, {
    title: props.title,
    source: props.source,
    unit: props.unit,
  });
  const texts: Record<string, PlacedText> = frame.texts;
  const plot = frame.plot;
  const n = props.bars.length;
  const max = Math.max(...props.bars.map((b) => Math.abs(b.value)), Number.EPSILON);
  const rowH = Math.min(plot.h / n, portrait ? 190 : 150);
  const top = plot.y + (plot.h - rowH * n) / 2;
  const scale = rowH / (portrait ? 190 : 150);
  const bars: Array<Rect & { ratio: number; highlight: boolean }> = [];
  const anyHighlight = props.bars.some((b) => b.highlight);

  props.bars.forEach((bar, i) => {
    const y = top + i * rowH;
    const label = fitText(
      {
        text: bar.label,
        role: "body",
        weight: 700,
        size: Math.round(38 * scale),
        minSize: 22,
        maxLines: 1,
        lineHeight: 1.25,
      },
      plot.w * 0.62,
      tokens.fonts,
    );
    const value = fitText(
      {
        text: valueText(bar.value, props.unit),
        role: "mono",
        weight: 500,
        size: Math.round(38 * scale),
        minSize: 22,
        maxLines: 1,
        lineHeight: 1.25,
        align: "right",
        tabular: true,
      },
      plot.w * 0.34,
      tokens.fonts,
    );
    const lineH = Math.max(label.height, value.height);
    texts[`label${i}`] = place(label, { x: plot.x, y, w: plot.w * 0.62, h: label.height });
    texts[`value${i}`] = place(value, {
      x: plot.x + plot.w * 0.66,
      y,
      w: plot.w * 0.34,
      h: value.height,
    });
    const barH = Math.max(14, Math.min(rowH - lineH - 30, 64 * scale));
    bars.push({
      x: plot.x,
      y: y + lineH + 10,
      w: plot.w,
      h: barH,
      ratio: Math.max(0, bar.value) / max,
      highlight: anyHighlight ? bar.highlight : true,
    });
  });
  return { texts, bars };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts, bars } = layout(props, ctx);
  const { colors, motion, radius } = ctx.tokens;
  const p = (i: number, delay = 0) => enter(frame, ctx.fps, motion, i, delay);
  const grow = (i: number) =>
    enter(frame, ctx.fps, { ...motion, enterMs: motion.enterMs * 2.4 }, i, motion.enterMs);
  return (
    <AbsoluteFill>
      <TextBlock t={texts.title!} color={colors.text} style={riseStyle(p(0))} />
      {texts.unit && <TextBlock t={texts.unit} color={colors.muted} style={riseStyle(p(1))} />}
      {bars.map((bar, i) => (
        <div key={i}>
          <div
            style={{
              position: "absolute",
              left: bar.x,
              top: bar.y,
              width: bar.w,
              height: bar.h,
              borderRadius: Math.min(radius, bar.h / 2),
              background: `${colors.text}12`,
              opacity: p(i + 1),
            }}
          />
          <div
            style={{
              position: "absolute",
              left: bar.x,
              top: bar.y,
              width: Math.max(bar.h * 0.5, bar.w * bar.ratio * grow(i)),
              height: bar.h,
              borderRadius: Math.min(radius, bar.h / 2),
              background: bar.highlight ? colors.accent : `${colors.muted}88`,
            }}
          />
          <TextBlock t={texts[`label${i}`]!} color={colors.text} style={riseStyle(p(i + 1), 16)} />
          <TextBlock
            t={texts[`value${i}`]!}
            color={bar.highlight ? colors.accent : colors.muted}
            style={{ opacity: grow(i) }}
          />
        </div>
      ))}
      {texts.source && (
        <TextBlock t={texts.source} color={colors.muted} style={{ opacity: p(bars.length + 1) }} />
      )}
    </AbsoluteFill>
  );
}

export const barChart: ComponentDef<"bar_chart"> = { layout, View };
