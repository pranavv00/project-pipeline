import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { measure, stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import {
  countProgress,
  countUp,
  enter,
  holdDrift,
  landPop,
  msToFrames,
  sceneFrame,
} from "../motion";
import { inkOn, riseStyle, TextBlock } from "../ui";
import { driftStyle, untabular } from "./kit";

type Props = ComponentProps["stat_callout"];

/** Room for the arrow and padding on the left of the delta pill. */
const PILL_LEAD = 72;
const PILL_PAD = 28;

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1560);
  const items: StackItem[] = [
    {
      key: "value",
      spec: {
        text: props.value,
        role: "display",
        weight: 800,
        size: portrait ? 300 : 290,
        minSize: 96,
        maxLines: 1,
        lineHeight: 1.02,
        letterSpacing: -0.035,
        tabular: true,
      },
      gapAfter: portrait ? 44 : 34,
    },
  ];
  if (props.delta) {
    items.push({
      key: "delta",
      spec: {
        text: props.delta,
        role: "body",
        weight: 700,
        size: portrait ? 44 : 40,
        minSize: 30,
        maxLines: 1,
        lineHeight: 1.7,
        tabular: true,
      },
      width: Math.min(w, 760) - PILL_LEAD - PILL_PAD,
      gapAfter: portrait ? 44 : 36,
    });
  }
  items.push({
    key: "label",
    spec: {
      text: props.label,
      role: "body",
      weight: 600,
      size: portrait ? 60 : 54,
      minSize: 34,
      maxLines: 3,
      lineHeight: 1.18,
    },
    width: Math.min(w, portrait ? w : 1180),
  });
  const anchor =
    tokens.look.anchor === "top" ? "top" : tokens.look.anchor === "bottom" ? "bottom" : "center";
  const { texts } = stack(items, { x: c.x, y: c.y, w, h: c.h }, tokens.fonts, anchor);
  const delta = texts.delta;
  if (delta) texts.delta = { ...delta, rect: { ...delta.rect, x: delta.rect.x + PILL_LEAD } };
  return { texts };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const raw = useCurrentFrame();
  const frame = sceneFrame(raw, ctx);
  const { texts } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion, radius } = tokens;
  const value = texts.value!;
  const { progress, landMs } = countProgress(frame, ctx, props.value, motion.enterMs + 900, 0);
  const landed = frame >= msToFrames(landMs, fps);
  const pop = landPop(frame, fps, landMs, 0.05);
  const after = (i: number) => enter(frame, fps, motion, i, landMs - 120);
  const direction = props.direction ?? "flat";
  const tone =
    direction === "up" ? colors.positive : direction === "down" ? colors.negative : colors.muted;
  const delta = texts.delta;
  const label = texts.label!;
  const shownValue = countUp(value.lines.join(" "), progress);
  // Digits count in equal slots so the number does not jitter, then settle to the face's own spacing.
  const settled = progress >= 1;
  const valueWidth = measure(
    value.lines[0]!,
    value.font,
    value.fontSize,
    value.letterSpacing,
    !settled,
  );
  const valueShown = settled ? untabular(value) : value;
  const marker = tokens.look.emphasis === "marker";
  const drift = holdDrift(Math.max(0, raw - msToFrames(landMs, fps)), fps);
  return (
    <AbsoluteFill style={driftStyle(drift, value.rect.x, value.rect.y + value.rect.h)}>
      {/* A rule under the number grows as it counts, and is full when the number lands. */}
      <div
        style={{
          position: "absolute",
          left: value.rect.x,
          top: marker ? value.rect.y + value.rect.h * 0.52 : value.rect.y + value.rect.h + 6,
          width: valueWidth * (marker ? after(0) : progress),
          height: marker ? value.rect.h * 0.4 : 10,
          borderRadius: marker ? 4 : 5,
          background: marker ? colors.captionHighlight : colors.accent,
          opacity: marker ? 0.9 : 0.35 + 0.65 * (landed ? 1 : 0),
        }}
      />
      <TextBlock
        t={valueShown}
        lines={[shownValue]}
        color={marker ? colors.text : colors.accent}
        style={{
          ...riseStyle(enter(frame, fps, motion, 0), 30),
          transform: `${riseStyle(enter(frame, fps, motion, 0), 30).transform} scale(${pop})`,
          transformOrigin: `0px ${value.rect.h}px`,
        }}
      />
      {delta && (
        <div style={{ opacity: after(1), transform: `translateY(${(1 - after(1)) * 16}px)` }}>
          <div
            style={{
              position: "absolute",
              left: delta.rect.x - PILL_LEAD,
              top: delta.rect.y,
              width: PILL_LEAD + delta.width + PILL_PAD,
              height: delta.rect.h,
              borderRadius: Math.min(delta.rect.h / 2, radius * 2 + 8),
              background: tone,
            }}
          >
            <svg
              width={34}
              height={34}
              viewBox="0 0 24 24"
              style={{ position: "absolute", left: 24, top: (delta.rect.h - 34) / 2 }}
            >
              {direction === "flat" ? (
                <rect x={3} y={10} width={18} height={4} rx={2} fill={inkOn(tone)} />
              ) : (
                <path
                  d="M12 3 L21 14 H15.5 V21 H8.5 V14 H3 Z"
                  fill={inkOn(tone)}
                  transform={direction === "down" ? "rotate(180 12 12)" : undefined}
                />
              )}
            </svg>
          </div>
          <TextBlock t={delta} color={inkOn(tone)} />
        </div>
      )}
      <TextBlock
        t={label}
        color={colors.text}
        reveal={(i) => enter(frame, fps, motion, i + 1, 80)}
      />
    </AbsoluteFill>
  );
}

export const statCallout: ComponentDef<"stat_callout"> = { layout, View };
