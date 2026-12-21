import type { ComponentProps } from "@studio/core";
import { random, useCurrentFrame } from "remotion";
import { stack } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";

const segmenter = new Intl.Segmenter("hi", { granularity: "grapheme" });
function layout(p: ComponentProps["name_card"], { stage, tokens }: SceneContext) {
  const b = stage.content,
    portrait = stage.aspect === "9:16";
  const d = Math.min(b.h * (portrait ? 0.35 : 0.76), b.w * (portrait ? 0.5 : 0.32));
  const x = portrait ? b.x + b.w / 2 : b.x + b.w * 0.2,
    y = portrait ? b.y + d / 2 + 10 : b.y + b.h / 2;
  const initials = p.name
    .split(/\s+/)
    .filter((_, i, a) => i === 0 || i === a.length - 1)
    .map((w) => segmenter.segment(w)[Symbol.iterator]().next().value?.segment)
    .join("")
    .toUpperCase();
  const seal = stack(
    [
      {
        key: "initials",
        spec: {
          text: initials,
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
          <g
            transform={`translate(${x} ${y}) rotate(${turn + (progress - 1) * 30}) scale(${(d / 400) * (0.88 + progress * 0.12)})`}
            stroke={c.accent}
            fill="none"
          >
            <circle r="198" strokeWidth="3" />
            <circle r="188" strokeWidth="2" />
            {Array.from({ length: 96 }, (_, i) => (
              <path
                key={i}
                d="M-5 187 Q0 143 5 187"
                transform={`rotate(${i * 3.75})`}
                strokeWidth="1.6"
              />
            ))}
            <circle r="160" strokeWidth="5" />
            <circle r="150" strokeWidth="2" strokeDasharray="2 5" />
            {[-1, 1].map((n) => (
              <path
                key={n}
                d="M0 -13L7 0 0 13 -7 0Z"
                transform={`translate(0 ${n * 113})`}
                fill={c.accent}
              />
            ))}
          </g>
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
