import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { fitText, place, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { BEAT, between, countProgress, countUp, enter, msToFrames, sceneFrame } from "../motion";
import { formatNumber, riseStyle, TextBlock } from "../ui";
import { chartFrame, CHART_TEXT_MIN } from "./chart-frame";
import { untabular } from "./kit";

type Props = ComponentProps["bar_chart"];

/** "%" reads best on each value; any longer unit goes under the title once. */
const valueText = (value: number, unit?: string) =>
  `${formatNumber(value)}${unit === "%" ? "%" : ""}`;

interface Bar extends Rect {
  /** Where the bar starts (the zero line) and its signed length as a share of the plot width. */
  zeroX: number;
  share: number;
  hero: boolean;
}

function layout(props: Props, { stage, tokens, language }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const textMin = portrait ? CHART_TEXT_MIN.portrait : CHART_TEXT_MIN.landscape;
  const noteSize = portrait ? 38 : 32;
  let note: ReturnType<typeof fitText> | null = null;
  if (props.note) {
    note = fitText(
      {
        text: props.note,
        role: "body",
        weight: 600,
        size: noteSize,
        minSize: textMin,
        maxLines: 2,
        lineHeight: 1.25,
      },
      stage.content.w - 56,
      tokens.fonts,
    );
  }
  const frame = chartFrame(stage, tokens, language, {
    title: props.title,
    source: props.source,
    unit: props.unit,
  });
  const texts: Record<string, PlacedText> = frame.texts;
  const plot = frame.plot;
  const n = props.bars.length;
  const values = props.bars.map((b) => b.value);
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  // The note sits right under the hero bar, so the hero's row is taller by the note.
  const noteGap = portrait ? 18 : 12;
  const noteBlock = note ? note.height + noteGap * 2 : 0;
  const rowMax = portrait ? 200 : 128;
  const rowH = Math.min((plot.h - noteBlock) / n, rowMax);
  const total = rowH * n + noteBlock;
  const top = tokens.look.anchor === "top" ? plot.y : plot.y + (plot.h - total) / 2;
  const scale = rowH / rowMax;
  const bars: Bar[] = [];
  const anyHighlight = props.bars.some((b) => b.highlight);
  const zeroX = plot.x + ((0 - lo) / span) * plot.w;
  const textSize = Math.max(textMin, Math.round((portrait ? 42 : 36) * Math.max(0.75, scale)));
  let noteBox = null as Rect | null;
  let y = top;

  props.bars.forEach((bar, i) => {
    const label = fitText(
      {
        text: bar.label,
        role: "body",
        weight: 600,
        size: textSize,
        minSize: textMin,
        maxLines: 1,
        lineHeight: 1.2,
      },
      plot.w * 0.6,
      tokens.fonts,
    );
    const value = fitText(
      {
        text: valueText(bar.value, props.unit),
        role: "display",
        weight: 800,
        size: textSize,
        minSize: textMin,
        maxLines: 1,
        lineHeight: 1.2,
        align: "right",
        tabular: true,
      },
      plot.w * 0.38,
      tokens.fonts,
    );
    const lineH = Math.max(label.height, value.height);
    texts[`label${i}`] = place(label, { x: plot.x, y, w: plot.w * 0.6, h: label.height });
    texts[`value${i}`] = place(value, {
      x: plot.x + plot.w * 0.62,
      y,
      w: plot.w * 0.38,
      h: value.height,
    });
    const barH = Math.max(
      16,
      Math.min(rowH - lineH - 22, (portrait ? 70 : 44) * Math.max(0.6, scale)),
    );
    const hero = anyHighlight ? bar.highlight : bar.value === hi;
    bars.push({
      x: plot.x,
      y: y + lineH + 10,
      w: plot.w,
      h: barH,
      zeroX,
      share: bar.value / span,
      hero,
    });
    y += rowH;
    if (hero && note && !noteBox) {
      const ny = y - rowH + lineH + 10 + barH + noteGap;
      texts.note = place(note, { x: plot.x + 56, y: ny, w: plot.w - 56, h: note.height });
      noteBox = { x: plot.x, y: ny, w: plot.w, h: note.height };
      y += noteBlock;
    }
  });
  return { texts, bars, noteBox };
}

/**
 * When each bar grows, in ms from the scene's start: the context bars one
 * after another, then the hero bar last, landing on the moment its value is
 * said.
 */
function growTimes(props: Props, ctx: SceneContext, bars: Bar[]) {
  const { motion } = ctx.tokens;
  const start = motion.enterMs * 0.8;
  const each = Math.max(motion.staggerMs * 1.6, 160);
  let k = 0;
  const times = bars.map((b) => (b.hero ? -1 : start + each * k++));
  const afterContext = start + each * k + 120;
  const heroIndex = bars.findIndex((b) => b.hero);
  const hero = heroIndex >= 0 ? props.bars[heroIndex]! : undefined;
  const heroText = hero ? valueText(hero.value, props.unit) : "";
  return times.map((t, i) =>
    t >= 0
      ? { from: t, to: t + motion.enterMs * 1.6 }
      : (() => {
          const land = countProgress(0, ctx, heroText, afterContext + 900, afterContext).landMs;
          return { from: Math.max(afterContext, land - BEAT.countMaxMs * 0.8), to: land, hero: i };
        })(),
  );
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, bars, noteBox } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion, radius } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  const times = growTimes(props, ctx, bars);
  const heroIndex = bars.findIndex((b) => b.hero);
  const heroLand = heroIndex >= 0 ? times[heroIndex]!.to : 0;
  const noteIn = enter(frame, fps, motion, 0, heroLand + 120);
  const trackColor = `${colors.text}10`;
  const context =
    tokens.look.background === "grid" || tokens.look.card === "paper"
      ? `${colors.muted}`
      : `${colors.muted}99`;
  return (
    <AbsoluteFill>
      <TextBlock t={texts.title!} color={colors.text} reveal={(i) => p(i)} />
      {texts.unit && <TextBlock t={texts.unit} color={colors.muted} style={riseStyle(p(1))} />}
      {/* The zero line, drawn first so the bars have somewhere to grow from. */}
      {bars.length > 0 && (
        <div
          style={{
            position: "absolute",
            left: bars[0]!.zeroX - 2,
            top: bars[0]!.y - 18,
            width: 4,
            height: (bars.at(-1)!.y + bars.at(-1)!.h - bars[0]!.y + 36) * p(1),
            background: `${colors.text}55`,
            borderRadius: 2,
          }}
        />
      )}
      {bars.map((bar, i) => {
        const g = between(frame, fps, motion, times[i]!.from, times[i]!.to);
        const length = Math.abs(bar.share) * bar.w * g;
        const left = bar.share >= 0 ? bar.zeroX : bar.zeroX - length;
        const value = props.bars[i]!;
        const shown = countUp(texts[`value${i}`]!.lines[0]!, value.value < 0 ? 1 : g);
        const landed = frame >= msToFrames(times[i]!.to, fps);
        return (
          <div key={i}>
            <div
              style={{
                position: "absolute",
                left: bar.x,
                top: bar.y,
                width: bar.w,
                height: bar.h,
                borderRadius: Math.min(radius, bar.h / 2),
                background: trackColor,
                opacity: p(i + 1),
              }}
            />
            <div
              style={{
                position: "absolute",
                left,
                top: bar.y,
                width: length,
                height: bar.h,
                borderRadius: Math.min(radius, bar.h / 2),
                background: bar.hero ? colors.accent : context,
                boxShadow:
                  bar.hero && landed
                    ? `0 0 0 ${Math.round(bar.h * 0.12)}px ${colors.accent}33`
                    : undefined,
              }}
            />
            <TextBlock
              t={texts[`label${i}`]!}
              color={bar.hero ? colors.text : colors.muted}
              style={riseStyle(p(i + 1), 14)}
            />
            <TextBlock
              t={landed ? untabular(texts[`value${i}`]!) : texts[`value${i}`]!}
              lines={[shown]}
              color={bar.hero ? colors.accent : colors.muted}
              style={{ opacity: Math.min(1, g * 3) }}
            />
          </div>
        );
      })}
      {noteBox && texts.note && heroIndex >= 0 && (
        <div style={{ opacity: noteIn }}>
          <svg
            width={ctx.stage.width}
            height={ctx.stage.height}
            style={{ position: "absolute", left: 0, top: 0 }}
          >
            {(() => {
              const hero = bars[heroIndex]!;
              const x = noteBox.x + 22;
              const y1 = hero.y + hero.h + 4;
              const y2 = texts.note.rect.y + texts.note.leading / 2;
              return (
                <>
                  <path
                    d={`M ${x} ${y1} L ${x} ${y2}`}
                    fill="none"
                    stroke={colors.accent}
                    strokeWidth={4}
                    pathLength={1}
                    strokeDasharray="1 1"
                    strokeDashoffset={1 - noteIn}
                  />
                  <circle cx={x} cy={y2} r={9} fill={colors.accent} />
                </>
              );
            })()}
          </svg>
          <TextBlock t={texts.note} color={colors.text} style={riseStyle(noteIn, 12)} />
        </div>
      )}
      {texts.source && (
        <TextBlock t={texts.source} color={colors.muted} style={{ opacity: p(bars.length + 1) }} />
      )}
    </AbsoluteFill>
  );
}

export const barChart: ComponentDef<"bar_chart"> = { layout, View };
