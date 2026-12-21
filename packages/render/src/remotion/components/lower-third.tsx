import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, holdDrift, sceneFrame } from "../motion";
import { Card, riseStyle, TextBlock } from "../ui";
import { driftStyle, Headline } from "./kit";

type Props = ComponentProps["lower_third"];

const PAD = 48;
const BAR = 14;

/**
 * Introduces a person or company. With no footage behind it, the name is the
 * picture: set large on a card with the look's accent edge, the role under a
 * rule. The card sits where the look anchors its content.
 */
function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1400);
  const band = tokens.look.emphasis === "band";
  const items: StackItem[] = [
    {
      key: "name",
      spec: {
        text: props.name,
        role: "display",
        weight: 800,
        size: portrait ? 116 : 112,
        minSize: 52,
        maxLines: portrait ? 3 : 2,
        lineHeight: band ? 1.14 : 1.02,
        letterSpacing: -0.02,
        uppercase: tokens.look.uppercaseHeadlines,
      },
      width: w - BAR - PAD * 2 - (band ? 40 : 0),
      gapAfter: portrait ? 44 : 36,
    },
  ];
  if (props.role) {
    items.push({
      key: "role",
      spec: {
        text: props.role,
        role: "body",
        weight: 500,
        size: portrait ? 48 : 44,
        minSize: 30,
        maxLines: 2,
        lineHeight: 1.28,
      },
      width: w - BAR - PAD * 2,
    });
  }
  const inner = {
    x: c.x + BAR + PAD + (band ? 20 : 0),
    y: c.y + PAD,
    w: w - BAR - PAD * 2,
    h: c.h - PAD * 2,
  };
  const anchor =
    tokens.look.anchor === "top" ? "top" : tokens.look.anchor === "bottom" ? "bottom" : "center";
  const fitted = stack(items, inner, tokens.fonts, anchor);
  const first = fitted.texts.name!;
  const card = { x: c.x, y: first.rect.y - PAD, w, h: fitted.height + PAD * 2 };
  const rule = fitted.texts.role ? fitted.texts.role.rect.y - (portrait ? 24 : 20) : null;
  return { texts: fitted.texts, card, rule };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const raw = useCurrentFrame();
  const frame = sceneFrame(raw, ctx);
  const { texts, card, rule } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  const name = texts.name!;
  const open = p(0);
  return (
    <AbsoluteFill style={driftStyle(holdDrift(raw, fps), card.x, card.y + card.h / 2)}>
      <div
        style={{
          clipPath: `inset(0 ${(1 - open) * 100}% 0 0)`,
          position: "absolute",
          inset: 0,
        }}
      >
        <Card
          {...card}
          tokens={tokens}
          accentEdge={{ side: "left", color: colors.accent, size: BAR }}
        />
      </div>
      <Headline t={name} tokens={tokens} reveal={(i) => p(i + 1)} />
      {rule !== null && (
        <div
          style={{
            position: "absolute",
            left: name.rect.x,
            top: rule,
            width: 120 * p(name.lines.length + 1),
            height: 6,
            borderRadius: 3,
            background: colors.accent,
          }}
        />
      )}
      {texts.role && (
        <TextBlock
          t={texts.role}
          color={colors.muted}
          style={riseStyle(p(name.lines.length + 1), 18)}
        />
      )}
    </AbsoluteFill>
  );
}

export const lowerThird: ComponentDef<"lower_third"> = { layout, View };
