import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { fitText, hasDevanagari, place, stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["lower_third"];

const PAD = 36;
const BAR = 12;

const graphemes = new Intl.Segmenter("hi", { granularity: "grapheme" });
const firstGrapheme = (word: string) =>
  graphemes.segment(word)[Symbol.iterator]().next().value?.segment ?? "";

function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  if (hasDevanagari(name)) return firstGrapheme(words[0] ?? "");
  return words.slice(0, 2).map(firstGrapheme).join("").toLocaleUpperCase("en-IN");
}

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const stripW = portrait ? c.w : Math.min(c.w, 1240);
  const items: StackItem[] = [
    {
      key: "name",
      spec: {
        text: props.name,
        role: "display",
        weight: 800,
        size: portrait ? 76 : 72,
        minSize: 40,
        maxLines: 2,
        lineHeight: 1.05,
      },
      gapAfter: 14,
    },
  ];
  if (props.role) {
    items.push({
      key: "role",
      spec: {
        text: props.role,
        role: "body",
        weight: 400,
        size: portrait ? 40 : 38,
        minSize: 26,
        maxLines: 2,
        lineHeight: 1.3,
      },
    });
  }
  // The strip sits at the bottom of the scene, the medallion fills the space above it.
  const inner = {
    x: c.x + BAR + PAD,
    y: c.y,
    w: stripW - BAR - PAD * 2,
    h: Math.min(c.h * 0.45, 420) - PAD * 2,
  };
  const fitted = stack(items, inner, tokens.fonts, "top");
  const shift = c.y + c.h - PAD - fitted.height - inner.y;
  const texts = Object.fromEntries(
    Object.entries(fitted.texts).map(([k, t]) => [
      k,
      { ...t, rect: { ...t.rect, y: t.rect.y + shift } },
    ]),
  );
  const strip = {
    x: c.x,
    y: c.y + c.h - fitted.height - PAD * 2,
    w: stripW,
    h: fitted.height + PAD * 2,
  };

  const above = { x: c.x, y: c.y, w: c.w, h: strip.y - c.y - 40 };
  const diameter = Math.max(0, Math.min(above.h, portrait ? 520 : 420));
  const medallion = {
    x: portrait ? c.x + (c.w - diameter) / 2 : c.x,
    y: above.y + (above.h - diameter) / 2,
    w: diameter,
    h: diameter,
  };
  const mono = fitText(
    {
      text: initials(props.name),
      role: "display",
      weight: 800,
      size: Math.round(diameter * 0.42),
      minSize: Math.round(diameter * 0.2),
      maxLines: 1,
      lineHeight: 1,
      align: "center",
    },
    diameter * 0.78,
    tokens.fonts,
  );
  texts.initials = place(mono, {
    x: medallion.x + diameter * 0.11,
    y: medallion.y + (diameter - mono.height) / 2,
    w: diameter * 0.78,
    h: mono.height,
  });
  return { texts, strip, medallion };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts, strip, medallion } = layout(props, ctx);
  const { colors, motion, radius } = ctx.tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          left: medallion.x,
          top: medallion.y,
          width: medallion.w,
          height: medallion.h,
          borderRadius: "50%",
          background: `conic-gradient(from 200deg, ${colors.accent}, ${colors.accentAlt}, ${colors.accent})`,
          padding: 10,
          transform: `scale(${0.85 + 0.15 * p(0)})`,
          opacity: p(0),
        }}
      >
        <div
          style={{ width: "100%", height: "100%", borderRadius: "50%", background: colors.surface }}
        />
      </div>
      <TextBlock t={texts.initials!} color={colors.text} style={{ opacity: p(1) }} />
      <div
        style={{
          position: "absolute",
          left: strip.x,
          top: strip.y,
          width: strip.w * p(1),
          height: strip.h,
          background: colors.surface,
          borderRadius: radius,
          overflow: "hidden",
        }}
      >
        <div style={{ width: BAR, height: "100%", background: colors.accent }} />
      </div>
      <TextBlock t={texts.name!} color={colors.text} style={riseStyle(p(2), 20)} />
      {texts.role && <TextBlock t={texts.role} color={colors.muted} style={riseStyle(p(3), 20)} />}
    </AbsoluteFill>
  );
}

export const lowerThird: ComponentDef<"lower_third"> = { layout, View };
