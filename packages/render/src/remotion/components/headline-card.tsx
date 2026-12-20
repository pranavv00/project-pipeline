import { AbsoluteFill, useCurrentFrame } from "remotion";
import { stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, isNumberish, riseStyle, TextBlock } from "../ui";
import type { ComponentProps } from "@studio/core";

type Props = ComponentProps["headline_card"];

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  // The top 56 px is kept for the accent bar drawn above the first line.
  const rect = { x: c.x, y: c.y + 56, w: portrait ? c.w : Math.min(c.w, 1480), h: c.h - 56 };
  const items: StackItem[] = [];
  if (props.kicker) {
    items.push({
      key: "kicker",
      spec: {
        text: props.kicker,
        role: "body",
        weight: 700,
        size: portrait ? 38 : 34,
        minSize: 26,
        maxLines: 1,
        lineHeight: 1.2,
        letterSpacing: 0.12,
        uppercase: true,
      },
      gapAfter: 34,
    });
  }
  items.push({
    key: "headline",
    spec: {
      text: props.headline,
      role: "display",
      weight: 800,
      size: portrait ? 128 : 116,
      minSize: 60,
      maxLines: portrait ? 6 : 3,
      lineHeight: 1.02,
      letterSpacing: -0.02,
    },
    gapAfter: 44,
  });
  if (props.subhead) {
    items.push({
      key: "subhead",
      spec: {
        text: props.subhead,
        role: "body",
        weight: 400,
        size: portrait ? 46 : 42,
        minSize: 30,
        maxLines: 3,
        lineHeight: 1.3,
      },
    });
  }
  const { texts } = stack(items, rect, tokens.fonts, "center");
  return { texts };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts } = layout(props, ctx);
  const { colors, motion } = ctx.tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  const headline = texts.headline!;
  const top = texts.kicker?.rect.y ?? headline.rect.y;
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          left: headline.rect.x,
          top: top - 40,
          width: 120 * p(0),
          height: 10,
          borderRadius: 5,
          background: colors.accent,
        }}
      />
      {texts.kicker && (
        <TextBlock t={texts.kicker} color={colors.accent} style={riseStyle(p(0), 20)} />
      )}
      <TextBlock
        t={headline}
        color={colors.text}
        style={riseStyle(p(1))}
        wordColor={(w) => (isNumberish(w) ? colors.accent : undefined)}
      />
      {texts.subhead && (
        <TextBlock t={texts.subhead} color={colors.muted} style={riseStyle(p(3), 24)} />
      )}
    </AbsoluteFill>
  );
}

export const headlineCard: ComponentDef<"headline_card"> = { layout, View };
