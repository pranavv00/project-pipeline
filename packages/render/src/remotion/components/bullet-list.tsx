import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { fitText, place, stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["bullet_list"];

const NUMBER_W = 96;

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
        size: portrait ? 76 : 66,
        minSize: 40,
        maxLines: 2,
        lineHeight: 1.05,
      },
      gapAfter: portrait ? 60 : 44,
    });
  }
  props.items.forEach((item, i) => {
    items.push({
      key: `item${i}`,
      spec: {
        text: item,
        role: "body",
        weight: 700,
        size: portrait ? 50 : 44,
        minSize: 28,
        maxLines: 3,
        lineHeight: 1.22,
        align: "right",
      },
      width: w - NUMBER_W,
      gapAfter: portrait ? 44 : 30,
    });
  });
  const { texts } = stack(items, { x: c.x, y: c.y, w, h: c.h }, tokens.fonts, "center");
  props.items.forEach((_, i) => {
    const item = texts[`item${i}`]!;
    const n = fitText(
      {
        text: String(i + 1).padStart(2, "0"),
        role: "mono",
        weight: 500,
        size: Math.round(item.fontSize * 0.8),
        minSize: 20,
        maxLines: 1,
        lineHeight: 1.22,
        tabular: true,
      },
      NUMBER_W - 34,
      tokens.fonts,
    );
    // The first 22 px of the number column holds the accent bar.
    texts[`number${i}`] = place(n, {
      x: c.x + 22,
      y: item.rect.y + (item.leading - n.leading) / 2,
      w: NUMBER_W - 34,
      h: n.height,
    });
  });
  return { texts };
}

/** Items build one at a time across the first 70 percent of the scene. */
export function revealFrame(index: number, count: number, durationInFrames: number): number {
  return Math.round((durationInFrames * 0.7 * index) / count);
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts } = layout(props, ctx);
  const { colors, motion } = ctx.tokens;
  const n = props.items.length;
  const shown = props.items.map((_, i) =>
    enter(frame - revealFrame(i, n, ctx.durationInFrames), ctx.fps, motion),
  );
  const latest = shown.reduce((last, p, i) => (p > 0 ? i : last), 0);
  return (
    <AbsoluteFill>
      {texts.title && (
        <TextBlock
          t={texts.title}
          color={colors.text}
          style={riseStyle(enter(frame, ctx.fps, motion))}
        />
      )}
      {props.items.map((_, i) => {
        const item = texts[`item${i}`]!;
        const p = shown[i]!;
        return (
          <div key={i} style={riseStyle(p, 28)}>
            <div
              style={{
                position: "absolute",
                left: item.rect.x - NUMBER_W,
                top: item.rect.y,
                width: 6,
                height: item.rect.h,
                borderRadius: 3,
                background: i === latest ? colors.accent : "transparent",
              }}
            />
            <TextBlock t={texts[`number${i}`]!} color={colors.accent} />
            <TextBlock
              t={item}
              color={colors.text}
              style={{ textAlign: "left", opacity: i === latest ? 1 : 0.62 }}
            />
          </div>
        );
      })}
    </AbsoluteFill>
  );
}

export const bulletList: ComponentDef<"bullet_list"> = { layout, View };
