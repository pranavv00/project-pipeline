import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { fitText, place, stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, msToFrames, revealTimes, sceneFrame } from "../motion";
import { inkOn, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["bullet_list"];

const NUMBER_W = 104;

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1500);
  const items: StackItem[] = [];
  if (props.title) {
    items.push({
      key: "title",
      spec: {
        text: props.title,
        role: "display",
        weight: 800,
        size: portrait ? 80 : 84,
        minSize: 36,
        maxLines: portrait ? 3 : 2,
        lineHeight: 1.03,
        letterSpacing: -0.015,
        uppercase: tokens.look.uppercaseHeadlines,
      },
      gapAfter: portrait ? 64 : 44,
    });
  }
  props.items.forEach((item, i) => {
    items.push({
      key: `item${i}`,
      spec: {
        text: item,
        role: "body",
        weight: 700,
        size: portrait ? 54 : 58,
        minSize: 30,
        maxLines: 3,
        lineHeight: 1.2,
        align: "right",
      },
      width: w - NUMBER_W,
      gapAfter: portrait ? 48 : 36,
    });
  });
  const anchor =
    tokens.look.anchor === "bottom" ? "bottom" : tokens.look.anchor === "top" ? "top" : "center";
  const { texts } = stack(items, { x: c.x, y: c.y, w, h: c.h }, tokens.fonts, anchor);
  props.items.forEach((_, i) => {
    const item = texts[`item${i}`]!;
    const n = fitText(
      {
        text: String(i + 1).padStart(2, "0"),
        role: "display",
        weight: 800,
        size: Math.round(item.fontSize * 0.86),
        minSize: 24,
        maxLines: 1,
        lineHeight: 1.2,
        tabular: true,
        align: "center",
      },
      NUMBER_W - 32,
      tokens.fonts,
    );
    texts[`number${i}`] = place(n, {
      x: c.x,
      y: item.rect.y + (item.leading - n.leading) / 2,
      w: NUMBER_W - 32,
      h: n.height,
    });
  });
  return { texts };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion } = tokens;
  const times = revealTimes(ctx, props.items).map((t) => Math.max(t, motion.enterMs * 0.6));
  const shown = times.map((t) => enter(frame, fps, motion, 0, t));
  const latest = times.reduce((last, t, i) => (frame >= msToFrames(t, fps) ? i : last), 0);
  return (
    <AbsoluteFill>
      {texts.title && (
        <TextBlock
          t={texts.title}
          color={colors.text}
          reveal={(i) => enter(frame, fps, motion, i)}
        />
      )}
      {props.items.map((_, i) => {
        const item = texts[`item${i}`]!;
        const number = texts[`number${i}`]!;
        const p = shown[i]!;
        const active = i === latest;
        const size = number.rect.w;
        return (
          <div key={i} style={riseStyle(p, 30)}>
            <div
              style={{
                position: "absolute",
                left: number.rect.x,
                top: number.rect.y + number.rect.h / 2 - size / 2,
                width: size,
                height: size,
                borderRadius: Math.min(tokens.radius, size / 2),
                background: active ? colors.accent : "transparent",
                border: active ? undefined : `3px solid ${colors.muted}66`,
              }}
            />
            <TextBlock
              t={{ ...number, rect: { ...number.rect, y: number.rect.y } }}
              color={active ? inkOn(colors.accent) : colors.muted}
            />
            <TextBlock
              t={item}
              color={colors.text}
              style={{ textAlign: "left", opacity: active ? 1 : 0.55 }}
            />
          </div>
        );
      })}
    </AbsoluteFill>
  );
}

/** Kept for callers that still spread items evenly: the frame item `index` of `count` appears on. */
export function revealFrame(index: number, count: number, durationInFrames: number): number {
  return Math.round((durationInFrames * 0.7 * index) / count);
}

export const bulletList: ComponentDef<"bullet_list"> = { layout, View };
