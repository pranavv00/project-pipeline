import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { fitText, place, stack, type PlacedText, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["comparison"];

const PAD = 30;
const BULLET = 30;

function layout(props: Props, { stage, tokens }: SceneContext) {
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
        size: portrait ? 64 : 58,
        minSize: 36,
        maxLines: 2,
        lineHeight: 1.06,
      },
      c.w,
      tokens.fonts,
    );
    texts.title = place(t, { x: c.x, y: top, w: c.w, h: t.height });
    top += t.height + 40;
  }
  let verdictBox: Rect | null = null;
  if (props.verdict) {
    const t = fitText(
      {
        text: props.verdict,
        role: "body",
        weight: 700,
        size: portrait ? 40 : 38,
        minSize: 26,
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
    bottom = verdictBox.y - 36;
  }

  const gap = portrait ? 28 : 64;
  const colW = (c.w - gap) / 2;
  const columns: Rect[] = [];
  (["left", "right"] as const).forEach((side, i) => {
    const col = props[side];
    const x = c.x + i * (colW + gap);
    const inner = { x: x + PAD, y: top + PAD, w: colW - PAD * 2, h: bottom - top - PAD * 2 };
    const items: StackItem[] = [
      {
        key: `${side}Heading`,
        spec: {
          text: col.heading,
          role: "display",
          weight: 800,
          size: portrait ? 48 : 50,
          minSize: 28,
          maxLines: 2,
          lineHeight: 1.08,
        },
        gapAfter: 34,
      },
      ...col.points.map((point, j): StackItem => ({
        key: `${side}Point${j}`,
        spec: {
          text: point,
          role: "body",
          weight: 400,
          size: portrait ? 34 : 36,
          minSize: 22,
          maxLines: 3,
          lineHeight: 1.28,
          align: "right",
        },
        width: inner.w - BULLET,
        gapAfter: 24,
      })),
    ];
    const fitted = stack(items, inner, tokens.fonts, "top");
    Object.assign(texts, fitted.texts);
    columns.push({ x, y: top, w: colW, h: bottom - top });
  });
  return { texts, columns, verdictBox };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts, columns, verdictBox } = layout(props, ctx);
  const { colors, motion, radius } = ctx.tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  const sides = [
    { side: "left" as const, tone: colors.accentAlt },
    { side: "right" as const, tone: colors.accent },
  ];
  const mid = columns[0]!.x + columns[0]!.w + (columns[1]!.x - columns[0]!.x - columns[0]!.w) / 2;
  return (
    <AbsoluteFill>
      {texts.title && <TextBlock t={texts.title} color={colors.text} style={riseStyle(p(0))} />}
      {sides.map(({ side, tone }, i) => {
        const col = columns[i]!;
        const base = 1 + i * 2;
        return (
          <div key={side} style={riseStyle(p(base), 30)}>
            <div
              style={{
                position: "absolute",
                left: col.x,
                top: col.y,
                width: col.w,
                height: col.h,
                borderRadius: radius,
                background: colors.surface,
                borderTop: `10px solid ${tone}`,
              }}
            />
            <TextBlock t={texts[`${side}Heading`]!} color={tone} />
            {props[side].points.map((_, j) => {
              const t = texts[`${side}Point${j}`]!;
              return (
                <div key={j} style={{ opacity: p(base + 1 + j) }}>
                  <div
                    style={{
                      position: "absolute",
                      left: t.rect.x - BULLET,
                      top: t.rect.y + t.leading / 2 - 6,
                      width: 12,
                      height: 12,
                      borderRadius: 6,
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
          left: mid - 36,
          // Straddles the cards' bottom edge, below where their stacked text ends.
          top: columns[0]!.y + columns[0]!.h - 36,
          width: 72,
          height: 72,
          borderRadius: 36,
          background: colors.text,
          color: colors.background,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: `"${ctx.tokens.fonts.display}"`,
          fontWeight: 800,
          fontSize: 28,
          transform: `scale(${p(2)})`,
        }}
      >
        VS
      </div>
      {verdictBox && texts.verdict && (
        <div style={riseStyle(p(6), 20)}>
          <div
            style={{
              position: "absolute",
              left: verdictBox.x,
              top: verdictBox.y,
              width: verdictBox.w,
              height: verdictBox.h,
              borderRadius: radius,
              border: `3px solid ${colors.accent}`,
            }}
          />
          <TextBlock t={texts.verdict} color={colors.text} />
        </div>
      )}
    </AbsoluteFill>
  );
}

export const comparison: ComponentDef<"comparison"> = { layout, View };
