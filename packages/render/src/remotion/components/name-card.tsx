import type { ComponentProps } from "@studio/core";
import { random, useCurrentFrame } from "remotion";
import { stack } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { initialsOf, Medallion } from "./medallion";

function layout(p: ComponentProps["name_card"], { stage, tokens }: SceneContext) {
  const b = stage.content,
    portrait = stage.aspect === "9:16";
  const d = Math.min(b.h * (portrait ? 0.35 : 0.76), b.w * (portrait ? 0.5 : 0.32));
  const x = portrait ? b.x + b.w / 2 : b.x + b.w * 0.2,
    y = portrait ? b.y + d / 2 + 10 : b.y + b.h / 2;
  const seal = stack(
    [
      {
        key: "initials",
        spec: {
          text: initialsOf(p.name),
          role: "serif",
          size: Math.floor(d * 0.4),
          minSize: 22,
          lineHeight: 1.05,
          weight: 600,
          maxLines: 1,
          align: "center",
        },
      },
    ],
    { x: x - d * 0.34, y: y - d * 0.33, w: d * 0.68, h: d * 0.69 },
    tokens.fonts,
  );
  const align = portrait ? "center" : "left";
  const body = stack(
    [
      {
        key: "dates",
        spec: {
          text: p.dates,
          role: "mono",
          size: 40,
          minSize: 21,
          lineHeight: 1.3,
          weight: 600,
          maxLines: 2,
          align,
        },
        gapAfter: 28,
      },
      {
        key: "name",
        spec: {
          text: p.name,
          role: "serif",
          size: 114,
          minSize: 26,
          lineHeight: 1.08,
          weight: 600,
          maxLines: 4,
          keepWords: true,
          align,
        },
        gapAfter: 22,
      },
      {
        key: "role",
        spec: {
          text: p.role,
          role: "body",
          size: 44,
          minSize: 22,
          lineHeight: 1.25,
          weight: 500,
          maxLines: 4,
          align,
        },
      },
    ],
    portrait
      ? { ...b, y: b.y + d + 32, h: b.h - d - 32 }
      : { ...b, x: b.x + b.w * 0.42, w: b.w * 0.58 },
    tokens.fonts,
  );
  return { texts: { ...seal.texts, ...body.texts }, x, y, d };
}
export const nameCard: ComponentDef<"name_card"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame(),
      { x, y, d, texts } = layout(props, ctx),
      c = ctx.tokens.colors;
    const turn = (random(ctx.seed ?? 0) - 0.5) * 30;
    const progress = enter(frame, ctx.fps, ctx.tokens.motion);
    const reveal = ctx.actions?.[0]?.atMs ?? 320;
    return (
      <>
        <svg style={{ position: "absolute", opacity: progress }} width="100%" height="100%">
          <Medallion x={x} y={y} d={d} turn={turn} progress={progress} color={c.accent} />
        </svg>
        {Object.entries(texts).map(([k, t], i) => (
          <TextBlock
            key={k}
            t={t}
            color={k === "dates" || k === "initials" ? c.accent : c.text}
            style={riseStyle(
              i === 0 ? progress : enter(frame, ctx.fps, ctx.tokens.motion, i - 1, reveal),
            )}
          />
        ))}
      </>
    );
  },
};
