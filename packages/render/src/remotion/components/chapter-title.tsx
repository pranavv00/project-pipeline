import type { ComponentProps } from "@studio/core";
import { random, useCurrentFrame } from "remotion";
import { stack } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { between, enter, sceneFrame } from "../motion";
import { riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["chapter_title"];
function layout(p: Props, { stage, tokens, language }: SceneContext) {
  const b = stage.content;
  const title = stack(
    [
      {
        key: "chapter",
        spec: {
          text: (language === "hi" ? "अध्याय " : "CHAPTER ") + String(p.number).padStart(2, "0"),
          role: "mono",
          size: 36,
          minSize: 22,
          weight: 600,
          letterSpacing: 0.15,
          lineHeight: 1.3,
          maxLines: 1,
          align: "center",
        },
        gapAfter: 40,
      },
      {
        key: "title",
        spec: {
          text: p.title,
          role: "serif",
          size: stage.aspect === "9:16" ? 112 : 144,
          minSize: 34,
          weight: 600,
          keepWords: true,
          lineHeight: 1.12,
          maxLines: 5,
          align: "center",
        },
        gapAfter: 30,
      },
      {
        key: "years",
        spec: {
          text: p.years ? [...new Set([p.years.from, p.years.to])].join(" – ") : "",
          role: "serif",
          size: 70,
          minSize: 30,
          weight: 500,
          lineHeight: 1.15,
          maxLines: 1,
          align: "center",
        },
      },
    ],
    { ...b, h: b.h - 140 },
    tokens.fonts,
  );
  const y = b.y + b.h - 95;
  const labels = (["from", "to"] as const).map(
    (key, i) =>
      stack(
        [
          {
            key,
            spec: {
              text: String(p.ruler[key]),
              role: "mono",
              weight: 500,
              size: 30,
              minSize: 18,
              maxLines: 1,
              lineHeight: 1.2,
              align: i ? "right" : "left",
            },
          },
        ],
        { x: b.x + (i * b.w) / 2, y: y + 26, w: b.w / 2, h: 60 },
        tokens.fonts,
        "top",
      ).texts,
  );
  return { texts: { ...title.texts, ...labels[0], ...labels[1] }, y };
}
export const chapterTitle: ComponentDef<"chapter_title"> = {
  layout,
  View({ props: p, ctx }) {
    const frame = useCurrentFrame(),
      { texts, y } = layout(p, ctx),
      b = ctx.stage.content,
      c = ctx.tokens.colors;
    const start = ctx.actions?.[0]?.atMs ?? 420;
    const slide = between(frame, ctx.fps, ctx.tokens.motion, start, start + 1250);
    const x = (year: number) => b.x + (b.w * (year - p.ruler.from)) / (p.ruler.to - p.ruler.from);
    const ticks = 40 + 10 * Math.floor(random(ctx.seed ?? 0) * 3);
    return (
      <>
        <svg width="100%" height="100%" style={{ position: "absolute" }}>
          <path d={`M${b.x} ${y}h${b.w}`} stroke={c.text} strokeWidth="3" />
          {Array.from({ length: ticks + 1 }, (_, i) => (
            <path
              key={i}
              d={`M${b.x + (i * b.w) / ticks} ${y}v-${i % 5 === 0 ? 38 : 15}`}
              stroke={c.text}
              strokeWidth={i % 5 === 0 ? 3 : 1.5}
            />
          ))}
          {p.years && (
            <g
              transform={`translate(${b.x + (x(p.years.from) - b.x) * slide} ${y})`}
              fill={c.accent}
            >
              <rect y="-6" height="12" width={(x(p.years.to) - x(p.years.from)) * slide} />
              <path d={`M${(x(p.years.to) - x(p.years.from)) * slide} 0l-15 -22v-35h30v35Z`} />
            </g>
          )}
        </svg>
        {Object.entries(texts).map(([key, t], i) => (
          <TextBlock
            key={key}
            t={t}
            color={key === "chapter" || key === "years" ? c.accent : c.text}
            style={riseStyle(enter(sceneFrame(frame, ctx), ctx.fps, ctx.tokens.motion, i))}
          />
        ))}
      </>
    );
  },
};
