import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, labels, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["source_card"];

const PAD = 48;

function layout(props: Props, { stage, tokens, language }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1300);
  const x = c.x + (c.w - w) / 2;
  const items: StackItem[] = [
    {
      key: "label",
      spec: {
        text: labels(language).source,
        role: "body",
        weight: 700,
        size: 28,
        minSize: 22,
        maxLines: 1,
        lineHeight: 1.2,
        letterSpacing: 0.16,
        uppercase: true,
      },
      gapAfter: 26,
    },
    {
      key: "publisher",
      spec: {
        text: props.publisher,
        role: "display",
        weight: 800,
        size: portrait ? 56 : 52,
        minSize: 32,
        maxLines: 2,
        lineHeight: 1.08,
      },
      gapAfter: 26,
    },
    {
      key: "headline",
      spec: {
        text: props.headline,
        role: "body",
        weight: 700,
        size: portrait ? 50 : 46,
        minSize: 28,
        maxLines: 5,
        lineHeight: 1.25,
      },
      gapAfter: 30,
    },
  ];
  if (props.date) {
    items.push({
      key: "date",
      spec: {
        text: props.date,
        role: "mono",
        weight: 500,
        size: 30,
        minSize: 22,
        maxLines: 1,
        lineHeight: 1.3,
        tabular: true,
      },
    });
  }
  const fitted = stack(
    items,
    { x: x + PAD, y: c.y + PAD, w: w - PAD * 2, h: c.h - PAD * 2 },
    tokens.fonts,
    "center",
  );
  const card = { x, y: fitted.texts.label!.rect.y - PAD, w, h: fitted.height + PAD * 2 };
  return { texts: fitted.texts, card };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts, card } = layout(props, ctx);
  const { colors, motion, radius } = ctx.tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  const divider = texts.headline!.rect.y - 15;
  return (
    <AbsoluteFill>
      <div style={{ ...riseStyle(p(0), 50), position: "absolute", inset: 0 }}>
        <div
          style={{
            position: "absolute",
            left: card.x,
            top: card.y,
            width: card.w,
            height: card.h,
            borderRadius: radius,
            background: colors.surface,
            border: `2px solid ${colors.text}14`,
            boxShadow: `0 30px 90px ${colors.background}`,
          }}
        />
        <div
          style={{
            position: "absolute",
            left: card.x + 48,
            top: divider,
            width: (card.w - 96) * p(2),
            height: 2,
            background: `${colors.text}22`,
          }}
        />
        <TextBlock t={texts.label!} color={colors.accent} />
        <TextBlock t={texts.publisher!} color={colors.text} style={riseStyle(p(1), 16)} />
        <TextBlock
          t={texts.headline!}
          color={colors.text}
          style={{ ...riseStyle(p(2), 16), opacity: 0.92 * p(2) }}
        />
        {texts.date && (
          <TextBlock t={texts.date} color={colors.muted} style={riseStyle(p(3), 12)} />
        )}
      </div>
    </AbsoluteFill>
  );
}

export const sourceCard: ComponentDef<"source_card"> = { layout, View };
