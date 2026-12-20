import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, labels, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["end_card"];

const PILL_X = 36;

function layout(props: Props, { stage, tokens, language }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1400);
  const items: StackItem[] = [
    {
      key: "brand",
      spec: {
        text: tokens.name,
        role: "body",
        weight: 700,
        size: 34,
        minSize: 24,
        maxLines: 1,
        lineHeight: 1.2,
        letterSpacing: 0.14,
        uppercase: true,
      },
      gapAfter: 40,
    },
    {
      key: "cta",
      spec: {
        text: props.cta,
        role: "display",
        weight: 800,
        size: portrait ? 108 : 100,
        minSize: 52,
        maxLines: 4,
        lineHeight: 1.02,
        letterSpacing: -0.02,
      },
      gapAfter: 48,
    },
    {
      key: "handle",
      spec: {
        text: props.handle ?? tokens.handle,
        role: "body",
        weight: 700,
        size: 46,
        minSize: 30,
        maxLines: 1,
        lineHeight: 1.9,
      },
      width: Math.min(w, 760) - PILL_X * 2,
      gapAfter: portrait ? 90 : 60,
    },
  ];
  if (props.nextTease) {
    items.push(
      {
        key: "nextLabel",
        spec: {
          text: labels(language).tomorrow,
          role: "body",
          weight: 700,
          size: 28,
          minSize: 22,
          maxLines: 1,
          lineHeight: 1.2,
          letterSpacing: 0.16,
          uppercase: true,
        },
        gapAfter: 14,
      },
      {
        key: "next",
        spec: {
          text: props.nextTease,
          role: "body",
          weight: 400,
          size: portrait ? 42 : 40,
          minSize: 28,
          maxLines: 3,
          lineHeight: 1.3,
        },
      },
    );
  }
  const { texts } = stack(items, { x: c.x, y: c.y, w, h: c.h }, tokens.fonts, "center");
  const handle = texts.handle!;
  texts.handle = { ...handle, rect: { ...handle.rect, x: handle.rect.x + PILL_X } };
  return { texts };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts } = layout(props, ctx);
  const { colors, motion } = ctx.tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  const handle = texts.handle!;
  return (
    <AbsoluteFill>
      <TextBlock t={texts.brand!} color={colors.accent} style={riseStyle(p(0), 16)} />
      <TextBlock t={texts.cta!} color={colors.text} style={riseStyle(p(1))} />
      <div
        style={{
          opacity: p(3),
          transform: `scale(${0.9 + 0.1 * p(3)})`,
          transformOrigin: "left center",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: handle.rect.x - PILL_X,
            top: handle.rect.y,
            width: handle.width + PILL_X * 2,
            height: handle.rect.h,
            borderRadius: handle.rect.h / 2,
            background: colors.accent,
          }}
        />
        <TextBlock t={handle} color={colors.background} />
      </div>
      {texts.nextLabel && (
        <TextBlock t={texts.nextLabel} color={colors.muted} style={riseStyle(p(5), 12)} />
      )}
      {texts.next && <TextBlock t={texts.next} color={colors.text} style={riseStyle(p(5), 12)} />}
    </AbsoluteFill>
  );
}

export const endCard: ComponentDef<"end_card"> = { layout, View };
