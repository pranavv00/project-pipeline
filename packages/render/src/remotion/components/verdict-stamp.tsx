import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { fitText, measure, place, stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, landPop, msToFrames, sceneFrame, wordSpokenAt } from "../motion";
import { labels, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["verdict_stamp"];

/** The stamp is drawn rotated, so it needs room beyond its text box. */
const STAMP_PAD_X = 48;
const STAMP_PAD_Y = 18;
const TILT = -6;

/**
 * The claim people repeat, then the verdict stamped across under it when the
 * voice gives it. A false or misleading claim is struck through as the stamp
 * lands.
 */
function layout(props: Props, { stage, tokens, language }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1500);
  const l = labels(language);
  const stampText = l.verdicts[props.verdict];
  const stamp = fitText(
    {
      text: stampText,
      role: "display",
      weight: 800,
      size: portrait ? 150 : 140,
      minSize: 64,
      maxLines: 1,
      lineHeight: 1.08,
      letterSpacing: 0.02,
      uppercase: true,
      align: "center",
    },
    Math.min(w, portrait ? w : 1100) - STAMP_PAD_X * 2 - 40,
    tokens.fonts,
  );
  const stampH = stamp.height + STAMP_PAD_Y * 2;
  const stampW = stamp.width + STAMP_PAD_X * 2;
  // The tilt makes the box taller by its width times sin(tilt).
  const tiltRoom = Math.ceil(Math.abs(Math.sin((TILT * Math.PI) / 180)) * stampW) + 12;
  const items: StackItem[] = [
    {
      key: "label",
      spec: {
        text: l.claim,
        role: "body",
        weight: 700,
        size: portrait ? 34 : 32,
        minSize: 24,
        maxLines: 1,
        lineHeight: 1.2,
        letterSpacing: 0.14,
        uppercase: true,
      },
      gapAfter: portrait ? 28 : 22,
    },
    {
      key: "claim",
      spec: {
        text: `“${props.claim}”`,
        role: tokens.fonts.serif ? "serif" : "display",
        weight: tokens.fonts.serif ? 600 : 700,
        size: portrait ? 72 : 66,
        minSize: 38,
        maxLines: portrait ? 5 : 3,
        lineHeight: 1.14,
        letterSpacing: -0.01,
      },
      gapAfter: portrait ? 64 : 44,
    },
    // A spacer the stamp is drawn in, as tall as the tilted stamp.
    {
      key: "stampSlot",
      spec: {
        ...stamp.spec,
        size: stamp.fontSize,
        minSize: stamp.fontSize,
        lineHeight: (stampH + tiltRoom) / stamp.fontSize,
      },
      width: stampW,
      gapAfter: portrait ? 56 : 40,
    },
  ];
  if (props.basis) {
    items.push({
      key: "basis",
      spec: {
        text: props.basis,
        role: "body",
        weight: 500,
        size: portrait ? 44 : 40,
        minSize: 28,
        maxLines: 3,
        lineHeight: 1.3,
      },
    });
  }
  const anchor =
    tokens.look.anchor === "top" ? "top" : tokens.look.anchor === "bottom" ? "bottom" : "center";
  const { texts } = stack(items, { x: c.x, y: c.y, w, h: c.h }, tokens.fonts, anchor);
  const slot = texts.stampSlot!;
  delete texts.stampSlot;
  // The stamp is left-aligned with the claim.
  const sx = c.x;
  const sy = slot.rect.y + tiltRoom / 2;
  texts.stamp = place(stamp, {
    x: sx + STAMP_PAD_X,
    y: sy + STAMP_PAD_Y,
    w: stamp.width,
    h: stamp.height,
  });
  const stampBox = { x: sx, y: sy, w: stampW, h: stampH };
  return { texts, stampBox };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, stampBox } = layout(props, ctx);
  const { tokens, fps, language } = ctx;
  const { colors, motion } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  const claim = texts.claim!;
  const sceneMs = (ctx.durationInFrames / fps) * 1000;
  // The stamp lands on the verdict word when it is said, else a little before half way.
  const said = wordSpokenAt(ctx, labels(language).verdicts[props.verdict]);
  const fallback = Math.max(motion.enterMs * 2 + 600, sceneMs * 0.42);
  const landMs = Math.max(motion.enterMs * 2 + 300, Math.min(said ?? fallback, sceneMs * 0.75));
  const land = frame >= msToFrames(landMs, fps);
  const slam = enter(frame, fps, { ...motion, easing: [0.5, 0, 0.75, 0] }, 0, landMs - 180, 180);
  const pop = landPop(frame, fps, landMs, -0.05);
  const tone =
    props.verdict === "true"
      ? colors.positive
      : props.verdict === "false" || props.verdict === "misleading"
        ? colors.negative
        : colors.accentAlt;
  const strike = props.verdict === "false" || props.verdict === "misleading";
  const strikeIn = enter(frame, fps, motion, 0, landMs, 380);
  return (
    <AbsoluteFill>
      <TextBlock t={texts.label!} color={colors.muted} style={riseStyle(p(0), 14)} />
      <TextBlock
        t={claim}
        color={colors.text}
        reveal={(i) => p(i + 1)}
        style={{ opacity: land && strike ? 0.6 : 1 }}
      />
      {strike &&
        claim.lines.map((line, i) => {
          const w = measure(line, claim.font, claim.fontSize, claim.letterSpacing);
          const x = claim.rect.x;
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: x - 6,
                top: claim.rect.y + i * claim.leading + claim.leading * 0.52,
                width: (w + 12) * Math.max(0, Math.min(1, strikeIn * claim.lines.length - i)),
                height: Math.max(5, Math.round(claim.fontSize * 0.08)),
                background: tone,
                borderRadius: 3,
              }}
            />
          );
        })}
      <div
        style={{
          position: "absolute",
          left: stampBox.x,
          top: stampBox.y,
          width: stampBox.w,
          height: stampBox.h,
          opacity: slam > 0 ? 1 : 0,
          transform: `rotate(${TILT}deg) scale(${(1 + (1 - slam) * 0.9) * pop})`,
          transformOrigin: "50% 50%",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            border: `${Math.round(stampBox.h * 0.07)}px solid ${tone}`,
            borderRadius: Math.min(tokens.radius, 16),
            background: `${tone}14`,
          }}
        />
        <TextBlock
          t={{
            ...texts.stamp!,
            rect: {
              ...texts.stamp!.rect,
              x: texts.stamp!.rect.x - stampBox.x,
              y: texts.stamp!.rect.y - stampBox.y,
            },
          }}
          color={tone}
        />
      </div>
      {texts.basis && (
        <TextBlock t={texts.basis} color={colors.text} style={riseStyle(p(0, landMs + 250), 18)} />
      )}
    </AbsoluteFill>
  );
}

export const verdictStamp: ComponentDef<"verdict_stamp"> = { layout, View };
