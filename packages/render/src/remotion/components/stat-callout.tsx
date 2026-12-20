import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["stat_callout"];

/** Room for the arrow and padding on the left of the delta pill. */
const PILL_LEAD = 76;
const PILL_PAD = 26;

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1500);
  const items: StackItem[] = [
    {
      key: "value",
      spec: {
        text: props.value,
        role: "display",
        weight: 800,
        size: portrait ? 300 : 280,
        minSize: 96,
        maxLines: 1,
        lineHeight: 1,
        letterSpacing: -0.03,
        tabular: true,
      },
      gapAfter: 30,
    },
  ];
  if (props.delta) {
    items.push({
      key: "delta",
      spec: {
        text: props.delta,
        role: "body",
        weight: 700,
        size: 44,
        minSize: 30,
        maxLines: 1,
        lineHeight: 1.75,
        tabular: true,
      },
      width: w - PILL_LEAD - PILL_PAD,
      gapAfter: 40,
    });
  }
  items.push({
    key: "label",
    spec: {
      text: props.label,
      role: "body",
      weight: 700,
      size: portrait ? 58 : 52,
      minSize: 32,
      maxLines: 3,
      lineHeight: 1.2,
    },
  });
  const { texts } = stack(items, { x: c.x, y: c.y, w, h: c.h }, tokens.fonts, "center");
  const delta = texts.delta;
  if (delta) texts.delta = { ...delta, rect: { ...delta.rect, x: delta.rect.x + PILL_LEAD } };
  return { texts };
}

/** Counts the number in a value like "₹1,240 Cr" or "42%" up from zero, keeping its prefix, suffix and grouping. */
function countUp(value: string, progress: number): string {
  const match = /^(\D*?)(\d[\d,]*(?:\.\d+)?)(.*)$/.exec(value);
  if (!match || progress >= 1) return value;
  const [, prefix, number, suffix] = match as unknown as [string, string, string, string];
  const target = Number(number.replace(/,/g, ""));
  const decimals = number.split(".")[1]?.length ?? 0;
  const indian = /\d,\d\d,\d{3}/.test(number);
  const grouped = number.includes(",");
  const current = target * progress;
  const formatted = grouped
    ? new Intl.NumberFormat(indian ? "en-IN" : "en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(current)
    : current.toFixed(decimals);
  return `${prefix}${formatted}${suffix}`;
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts } = layout(props, ctx);
  const { colors, motion, radius } = ctx.tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  const counting = enter(frame, ctx.fps, { ...motion, enterMs: motion.enterMs * 2.2 }, 0);
  const value = texts.value!;
  const direction = props.direction ?? "flat";
  const tone =
    direction === "up" ? colors.positive : direction === "down" ? colors.negative : colors.muted;
  const delta = texts.delta;
  return (
    <AbsoluteFill>
      <TextBlock
        t={{ ...value, lines: [countUp(value.lines.join(" "), counting)] }}
        color={colors.accent}
        style={riseStyle(p(0), 30)}
      />
      {delta && (
        <>
          <div
            style={{
              position: "absolute",
              left: delta.rect.x - PILL_LEAD,
              top: delta.rect.y,
              width: PILL_LEAD + delta.width + PILL_PAD,
              height: delta.rect.h,
              borderRadius: delta.rect.h / 2,
              background: `${tone}26`,
              border: `3px solid ${tone}`,
              opacity: p(2),
            }}
          >
            <svg
              width={36}
              height={36}
              viewBox="0 0 24 24"
              style={{ position: "absolute", left: 26, top: (delta.rect.h - 36) / 2 - 3 }}
            >
              {direction === "flat" ? (
                <rect x={3} y={10} width={18} height={4} rx={2} fill={tone} />
              ) : (
                <path
                  d="M12 3 L21 15 H15 V21 H9 V15 H3 Z"
                  fill={tone}
                  transform={direction === "down" ? "rotate(180 12 12)" : undefined}
                />
              )}
            </svg>
          </div>
          <TextBlock t={delta} color={tone} style={{ opacity: p(2) }} />
        </>
      )}
      <div
        style={{
          position: "absolute",
          left: texts.label!.rect.x,
          top: texts.label!.rect.y - 22,
          width: 96 * p(3),
          height: 6,
          borderRadius: radius,
          background: colors.muted,
        }}
      />
      <TextBlock t={texts.label!} color={colors.text} style={riseStyle(p(3), 20)} />
    </AbsoluteFill>
  );
}

export const statCallout: ComponentDef<"stat_callout"> = { layout, View };
