import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, holdDrift, sceneFrame } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { driftStyle } from "./kit";

type Props = ComponentProps["quote_card"];

/** Space above the quote for the drawn quotation mark. */
const MARK = 140;

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1500);
  const serif = tokens.fonts.serif !== undefined;
  const items: StackItem[] = [
    {
      key: "quote",
      spec: {
        text: props.quote,
        role: serif ? "serif" : "display",
        weight: serif ? 500 : 800,
        size: portrait ? 78 : 70,
        minSize: 40,
        maxLines: portrait ? 8 : 5,
        lineHeight: serif ? 1.16 : 1.1,
        letterSpacing: serif ? -0.01 : -0.015,
      },
      gapAfter: 56,
    },
    {
      key: "attribution",
      spec: {
        text: props.attribution,
        role: "body",
        weight: 700,
        size: portrait ? 42 : 38,
        minSize: 28,
        maxLines: 2,
        lineHeight: 1.25,
        align: "right",
      },
      width: w - 72,
      gapAfter: 10,
    },
  ];
  if (props.source) {
    items.push({
      key: "source",
      spec: {
        text: props.source,
        role: "body",
        weight: 500,
        size: portrait ? 34 : 30,
        minSize: 26,
        maxLines: 1,
        lineHeight: 1.3,
        align: "right",
      },
      width: w - 72,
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
  const raw = useCurrentFrame();
  const frame = sceneFrame(raw, ctx);
  const { texts } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  const quote = texts.quote!;
  const attribution = texts.attribution!;
  const lines = quote.lines.length;
  return (
    <AbsoluteFill style={driftStyle(holdDrift(raw, fps), quote.rect.x, quote.rect.y)}>
      <svg
        width={150}
        height={110}
        viewBox="0 0 150 110"
        style={{
          position: "absolute",
          left: quote.rect.x - 4,
          top: quote.rect.y - MARK + 10,
          opacity: p(0),
          transform: `translateY(${(1 - p(0)) * 30}px)`,
        }}
      >
        <path
          d="M0 110 V62 C0 26 18 6 54 0 L60 18 C40 24 32 38 32 52 H62 V110 Z M88 110 V62 C88 26 106 6 142 0 L148 18 C128 24 120 38 120 52 H150 V110 Z"
          fill={colors.accent}
        />
      </svg>
      <TextBlock t={quote} color={colors.text} reveal={(i) => p(i + 1)} />
      <div
        style={{
          position: "absolute",
          left: quote.rect.x,
          top: attribution.rect.y + attribution.leading / 2 - 3,
          width: 48 * p(lines + 1),
          height: 6,
          borderRadius: 3,
          background: colors.accent,
        }}
      />
      <TextBlock
        t={attribution}
        color={colors.text}
        style={{ textAlign: "left", ...riseStyle(p(lines + 1), 16) }}
      />
      {texts.source && (
        <TextBlock
          t={texts.source}
          color={colors.muted}
          style={{ textAlign: "left", ...riseStyle(p(lines + 2), 16) }}
        />
      )}
    </AbsoluteFill>
  );
}

export const quoteCard: ComponentDef<"quote_card"> = { layout, View };
