import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["quote_card"];

/** Space above the quote for the drawn quotation mark. */
const MARK = 130;

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1500);
  const items: StackItem[] = [
    {
      key: "quote",
      spec: {
        text: props.quote,
        role: "display",
        weight: 800,
        size: portrait ? 74 : 66,
        minSize: 36,
        maxLines: portrait ? 8 : 5,
        lineHeight: 1.12,
        letterSpacing: -0.01,
      },
      gapAfter: 52,
    },
    {
      key: "attribution",
      spec: {
        text: props.attribution,
        role: "body",
        weight: 700,
        size: portrait ? 42 : 40,
        minSize: 28,
        maxLines: 2,
        lineHeight: 1.25,
        align: "right",
      },
      width: w - 64,
      gapAfter: 10,
    },
  ];
  if (props.source) {
    items.push({
      key: "source",
      spec: {
        text: props.source,
        role: "body",
        weight: 400,
        size: 32,
        minSize: 24,
        maxLines: 1,
        lineHeight: 1.3,
        align: "right",
      },
      width: w - 64,
    });
  }
  const { texts } = stack(
    items,
    { x: c.x, y: c.y + MARK, w, h: c.h - MARK },
    tokens.fonts,
    "center",
  );
  return { texts };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts } = layout(props, ctx);
  const { colors, motion } = ctx.tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  const quote = texts.quote!;
  const attribution = texts.attribution!;
  return (
    <AbsoluteFill>
      <svg
        width={150}
        height={110}
        viewBox="0 0 150 110"
        style={{
          position: "absolute",
          left: quote.rect.x - 6,
          top: quote.rect.y - MARK + 6,
          opacity: p(0),
          transform: `scale(${0.7 + 0.3 * p(0)})`,
          transformOrigin: "left bottom",
        }}
      >
        <path
          d="M0 110 V62 C0 26 18 6 54 0 L60 18 C40 24 32 38 32 52 H62 V110 Z M88 110 V62 C88 26 106 6 142 0 L148 18 C128 24 120 38 120 52 H150 V110 Z"
          fill={colors.accent}
        />
      </svg>
      <TextBlock t={quote} color={colors.text} style={riseStyle(p(1))} />
      <div
        style={{
          position: "absolute",
          left: quote.rect.x,
          top: attribution.rect.y + attribution.leading / 2 - 3,
          width: 44 * p(3),
          height: 6,
          borderRadius: 3,
          background: colors.accent,
        }}
      />
      <TextBlock
        t={attribution}
        color={colors.text}
        style={{ textAlign: "left", ...riseStyle(p(3), 16) }}
      />
      {texts.source && (
        <TextBlock
          t={texts.source}
          color={colors.muted}
          style={{ textAlign: "left", ...riseStyle(p(4), 16) }}
        />
      )}
    </AbsoluteFill>
  );
}

export const quoteCard: ComponentDef<"quote_card"> = { layout, View };
