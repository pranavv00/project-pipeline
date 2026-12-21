import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { fitText, place, stack, type PlacedText, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { between, enter, revealTimes, sceneFrame } from "../motion";
import { riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["timeline"];

const SPINE = 56;

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const texts: Record<string, PlacedText> = {};
  let top = c.y;
  if (props.title) {
    const t = fitText(
      {
        text: props.title,
        role: "display",
        weight: 800,
        size: portrait ? 76 : 68,
        minSize: 40,
        maxLines: 2,
        lineHeight: 1.04,
        letterSpacing: -0.015,
        uppercase: tokens.look.uppercaseHeadlines,
      },
      c.w,
      tokens.fonts,
    );
    texts.title = place(t, { x: c.x, y: top, w: c.w, h: t.height });
    top += t.height + (portrait ? 64 : 56);
  }
  const area = { x: c.x, y: top, w: c.w, h: c.y + c.h - top };
  const n = props.events.length;
  const dots: Array<{ x: number; y: number }> = [];

  if (portrait) {
    // A vertical spine on the left, events stacked down it.
    const items: StackItem[] = props.events.flatMap((e, i): StackItem[] => [
      {
        key: `when${i}`,
        spec: {
          text: e.when,
          role: "mono",
          weight: 500,
          size: 40,
          minSize: 26,
          maxLines: 1,
          lineHeight: 1.25,
          tabular: true,
          align: "right",
        },
        width: area.w - SPINE,
        gapAfter: 6,
      },
      {
        key: `what${i}`,
        spec: {
          text: e.what,
          role: "body",
          weight: 700,
          size: 50,
          minSize: 28,
          maxLines: 2,
          lineHeight: 1.25,
          align: "right",
        },
        width: area.w - SPINE,
        gapAfter: 44,
      },
    ]);
    const fitted = stack(items, area, tokens.fonts, "center");
    Object.assign(texts, fitted.texts);
    props.events.forEach((_, i) => {
      const when = texts[`when${i}`]!;
      dots.push({ x: area.x + 14, y: when.rect.y + when.leading / 2 });
    });
    const first = dots[0]!;
    const last = dots.at(-1)!;
    return { texts, dots, spine: { x1: first.x, y1: first.y, x2: last.x, y2: last.y } };
  }

  // Landscape: a horizontal spine with one column per event.
  const gap = 36;
  const colW = (area.w - gap * (n - 1)) / n;
  const spineY = area.y + 20;
  props.events.forEach((e, i) => {
    const x = area.x + i * (colW + gap);
    const fitted = stack(
      [
        {
          key: `when${i}`,
          spec: {
            text: e.when,
            role: "mono",
            weight: 500,
            size: 44,
            minSize: 26,
            maxLines: 1,
            lineHeight: 1.25,
            tabular: true,
          },
          gapAfter: 16,
        },
        {
          key: `what${i}`,
          spec: {
            text: e.what,
            role: "body",
            weight: 700,
            size: 46,
            minSize: 26,
            maxLines: 5,
            lineHeight: 1.25,
          },
        },
      ],
      { x, y: spineY + 56, w: colW, h: area.y + area.h - spineY - 56 },
      tokens.fonts,
      "top",
    );
    Object.assign(texts, fitted.texts);
    dots.push({ x: x + 12, y: spineY });
  });
  return { texts, dots, spine: { x1: area.x, y1: spineY, x2: area.x + area.w, y2: spineY } };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, dots, spine } = layout(props, ctx);
  const { colors, motion } = ctx.tokens;
  // Each event lands when the voice reaches it; the spine draws ahead of the events.
  const times = revealTimes(
    ctx,
    props.events.map((e) => `${e.when} ${e.what}`),
  ).map((t, i) => Math.max(t, motion.enterMs * 0.6 + i * motion.staggerMs));
  const p = (i: number) => enter(frame, ctx.fps, motion, 0, times[i]);
  const draw = between(
    frame,
    ctx.fps,
    motion,
    motion.enterMs * 0.3,
    times.at(-1)! + motion.enterMs,
  );
  return (
    <AbsoluteFill>
      {texts.title && (
        <TextBlock
          t={texts.title}
          color={colors.text}
          reveal={(i) => enter(frame, ctx.fps, motion, i)}
        />
      )}
      <svg
        width={ctx.stage.width}
        height={ctx.stage.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        <line
          x1={spine.x1}
          y1={spine.y1}
          x2={spine.x1 + (spine.x2 - spine.x1) * draw}
          y2={spine.y1 + (spine.y2 - spine.y1) * draw}
          stroke={colors.muted}
          strokeOpacity={0.5}
          strokeWidth={4}
        />
        {dots.map((d, i) => (
          <g key={i} opacity={Math.min(1, p(i) * 2)}>
            <circle cx={d.x} cy={d.y} r={22 * p(i)} fill={colors.accent} fillOpacity={0.22} />
            <circle
              cx={d.x}
              cy={d.y}
              r={11}
              fill={i === dots.length - 1 ? colors.accent : colors.background}
              stroke={colors.accent}
              strokeWidth={5}
            />
          </g>
        ))}
      </svg>
      {props.events.map((_, i) => (
        <div key={i} style={riseStyle(p(i), 20)}>
          <TextBlock t={texts[`when${i}`]!} color={colors.accent} style={{ textAlign: "left" }} />
          <TextBlock t={texts[`what${i}`]!} color={colors.text} style={{ textAlign: "left" }} />
        </div>
      ))}
    </AbsoluteFill>
  );
}

export const timeline: ComponentDef<"timeline"> = { layout, View };
