import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { fitText, place, stack, type PlacedText, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, revealTimes, sceneFrame } from "../motion";
import { Card, fontCss, inkOn, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["comparison"];

const PAD = 36;
const BULLET = 34;
const SIDES = ["left", "right"] as const;

/** 9:16 stacks the cards; when a long pair cannot fit stacked, it sets them side by side instead. */
function layout(props: Props, ctx: SceneContext) {
  const portrait = ctx.stage.aspect === "9:16";
  if (portrait) {
    const stacked = build(props, ctx, true);
    if (!Object.values(stacked.texts).some((t) => t.overflow)) return stacked;
  }
  return build(props, ctx, false);
}

function build(props: Props, { stage, tokens }: SceneContext, stacked: boolean) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const texts: Record<string, PlacedText> = {};
  let top = c.y;
  let bottom = c.y + c.h;

  if (props.title) {
    const t = fitText(
      {
        text: props.title,
        role: "display",
        weight: 800,
        size: portrait ? 68 : 60,
        minSize: 34,
        maxLines: 2,
        lineHeight: 1.04,
        letterSpacing: -0.015,
        uppercase: tokens.look.uppercaseHeadlines,
      },
      portrait ? c.w : Math.min(c.w, 1400),
      tokens.fonts,
    );
    texts.title = place(t, { x: c.x, y: top, w: t.width + 1, h: t.height });
    top += t.height + (portrait ? 44 : 32);
  }
  let verdictBox: Rect | null = null;
  if (props.verdict) {
    const t = fitText(
      {
        text: props.verdict,
        role: "body",
        weight: 700,
        size: portrait ? 42 : 38,
        minSize: 28,
        maxLines: 2,
        lineHeight: 1.25,
        align: "center",
      },
      c.w - PAD * 2,
      tokens.fonts,
    );
    verdictBox = { x: c.x, y: bottom - t.height - PAD, w: c.w, h: t.height + PAD };
    texts.verdict = place(t, {
      x: c.x + PAD,
      y: verdictBox.y + PAD / 2,
      w: c.w - PAD * 2,
      h: t.height,
    });
    bottom = verdictBox.y - (portrait ? 32 : 28);
  }

  // 9:16 stacks the two options, so each gets the full width; 16:9 sets them side by side.
  // Cards are as tall as their content (the taller of the two), and the pair is centred.
  const pad = stacked ? 30 : portrait ? 22 : PAD;
  const gap = stacked ? 48 : portrait ? 36 : 80;
  const cardW = stacked ? c.w : (c.w - gap) / 2;
  const maxCardH = stacked ? (bottom - top - gap) / 2 : bottom - top;
  const fitted = SIDES.map((side, i) => {
    const col = props[side];
    const x = stacked ? c.x : c.x + i * (cardW + gap);
    const inner = { x: x + pad + 10, y: 0, w: cardW - pad * 2 - 10, h: maxCardH - pad * 2 };
    const items: StackItem[] = [
      {
        key: `${side}Heading`,
        spec: {
          text: col.heading,
          role: "display",
          weight: 800,
          size: stacked ? 62 : portrait ? 48 : 64,
          minSize: 32,
          maxLines: 2,
          lineHeight: 1.06,
        },
        gapAfter: portrait ? 16 : 30,
      },
      ...col.points.map((point, j): StackItem => ({
        key: `${side}Point${j}`,
        spec: {
          text: point,
          role: "body",
          weight: 500,
          size: stacked ? 44 : portrait ? 36 : 44,
          minSize: stacked ? 28 : 26,
          maxLines: stacked ? 2 : 4,
          lineHeight: 1.22,
          align: "right",
        },
        width: inner.w - BULLET,
        gapAfter: stacked ? 10 : portrait ? 8 : 22,
      })),
    ];
    return { x, result: stack(items, inner, tokens.fonts, "top") };
  });
  const cardH = Math.max(...fitted.map((f) => f.result.height)) + pad * 2;
  const groupH = stacked ? cardH * 2 + gap : cardH;
  // The verdict follows the cards; cards and verdict together are centred under the title.
  const verdictGap = portrait ? 32 : 28;
  const below = verdictBox ? verdictGap + verdictBox.h : 0;
  const groupY = top + Math.max(0, (c.y + c.h - top - groupH - below) / 2);
  if (verdictBox && texts.verdict) {
    const dy = groupY + groupH + verdictGap - verdictBox.y;
    verdictBox = { ...verdictBox, y: verdictBox.y + dy };
    texts.verdict = {
      ...texts.verdict,
      rect: { ...texts.verdict.rect, y: texts.verdict.rect.y + dy },
    };
  }
  const cards: Rect[] = [];
  fitted.forEach(({ x, result }, i) => {
    const y = stacked ? groupY + i * (cardH + gap) : groupY;
    for (const [k, t] of Object.entries(result.texts))
      texts[k] = {
        ...t,
        rect: { ...t.rect, y: t.rect.y + y + pad + (cardH - pad * 2 - result.height) / 2 },
      };
    cards.push({ x, y, w: cardW, h: cardH });
  });
  return { texts, cards, verdictBox, stacked };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, cards, verdictBox, stacked } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion, radius } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  const tones = [colors.accentAlt, colors.accent];
  const order = SIDES.flatMap((side) => [props[side].heading, ...props[side].points]);
  const times = revealTimes(ctx, order);
  let k = 0;
  const sideTimes = SIDES.map((side) => {
    const heading = times[k++]!;
    const points = props[side].points.map(() => times[k++]!);
    return { heading, points };
  });
  const verdictAt = Math.max(...times) + 500;
  const [a, b] = cards as [Rect, Rect];
  const vsX = stacked ? a.x + a.w / 2 : a.x + a.w + (b.x - a.x - a.w) / 2;
  const vsY = stacked ? a.y + a.h + (b.y - a.y - a.h) / 2 : a.y + a.h / 2;
  const vs = p(0, sideTimes[1]!.heading);
  return (
    <AbsoluteFill>
      {texts.title && <TextBlock t={texts.title} color={colors.text} reveal={(i) => p(i)} />}
      {SIDES.map((side, i) => {
        const card = cards[i]!;
        const tone = tones[i]!;
        const inAt = sideTimes[i]!.heading;
        const shown = enter(frame, fps, motion, 0, inAt);
        const fromX = stacked ? 0 : (i === 0 ? -1 : 1) * 60 * (1 - shown);
        const fromY = stacked ? (1 - shown) * 50 : 0;
        return (
          <div
            key={side}
            style={{
              opacity: Math.min(1, shown * 1.5),
              transform: `translate(${fromX}px, ${fromY}px)`,
            }}
          >
            <Card {...card} tokens={tokens} accentEdge={{ side: "left", color: tone, size: 12 }} />
            <TextBlock t={texts[`${side}Heading`]!} color={tone} />
            {props[side].points.map((_, j) => {
              const t = texts[`${side}Point${j}`]!;
              const q = enter(frame, fps, motion, 0, sideTimes[i]!.points[j]);
              return (
                <div key={j} style={riseStyle(q, 14)}>
                  <div
                    style={{
                      position: "absolute",
                      left: t.rect.x - BULLET,
                      top: t.rect.y + t.leading / 2 - 7,
                      width: 14,
                      height: 14,
                      borderRadius: 7,
                      background: tone,
                    }}
                  />
                  <TextBlock t={t} color={colors.text} style={{ textAlign: "left" }} />
                </div>
              );
            })}
          </div>
        );
      })}
      <div
        style={{
          position: "absolute",
          left: vsX - 44,
          top: vsY - 44,
          width: 88,
          height: 88,
          borderRadius: 44,
          background: colors.text,
          color: colors.background,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          ...fontCss({ family: tokens.fonts.display, weight: 800 }),
          fontSize: 34,
          transform: `scale(${vs}) rotate(${(1 - vs) * -40}deg)`,
          border: `6px solid ${colors.background}`,
        }}
      >
        VS
      </div>
      {verdictBox && texts.verdict && (
        <div style={riseStyle(enter(frame, fps, motion, 0, verdictAt), 20)}>
          <div
            style={{
              position: "absolute",
              left: verdictBox.x,
              top: verdictBox.y,
              width: verdictBox.w,
              height: verdictBox.h,
              borderRadius: radius,
              background: colors.accent,
            }}
          />
          <TextBlock t={texts.verdict} color={inkOn(colors.accent)} />
        </div>
      )}
    </AbsoluteFill>
  );
}

export const comparison: ComponentDef<"comparison"> = { layout, View };
