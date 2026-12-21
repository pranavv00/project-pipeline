import { typingSteps, type ComponentProps } from "@studio/core";
import { random, useCurrentFrame } from "remotion";
import { stack, measure } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { TextBlock } from "../ui";

function layout(p: ComponentProps["typewriter_page"], { stage, tokens }: SceneContext) {
  const b = stage.content,
    pad = stage.aspect === "9:16" ? 72 : 150;
  return stack(
    [
      {
        key: "page",
        spec: {
          text: p.text,
          role: "mono",
          size: 80,
          minSize: 22,
          maxLines: 10,
          weight: 500,
          lineHeight: 1.4,
          keepWords: true,
        },
      },
    ],
    { x: b.x + pad, y: b.y + 64, w: b.w - 2 * pad, h: b.h - 128 },
    tokens.fonts,
  );
}
export const typewriterPage: ComponentDef<"typewriter_page"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame(),
      b = ctx.stage.content,
      t = layout(props, ctx).texts.page!,
      c = ctx.tokens.colors;
    const content = props.text.replace(/\s+/g, " ");
    const steps = typingSteps(props, ctx.actions ?? []);
    const typed = steps
      .filter((s) => s.atMs <= (frame * 1000) / ctx.fps)
      .map((s) => s.segment)
      .join("");
    let cursor = 0,
      row = 0;
    const lines = t.lines.map((line, i) => {
      const from = content.indexOf(line, cursor);
      cursor = from + line.length;
      if (typed.length >= from) row = i;
      return typed.slice(from, cursor);
    });
    const x = t.rect.x + measure(lines[row]!, t.font, t.fontSize) / 1.04;
    const y = t.rect.y + row * t.leading;
    const inset = 14 + random(ctx.seed ?? 0) * 18;
    return (
      <>
        <div
          style={{
            position: "absolute",
            left: b.x + inset,
            top: b.y + 14,
            width: b.w - 2 * inset,
            height: b.h - 28,
            background: c.surface,
            border: "2px solid " + c.muted,
          }}
        />
        <svg width="100%" height="100%" style={{ position: "absolute" }}>
          <path
            d={`M${t.rect.x - 30} ${b.y + 16}v${b.h - 32}`}
            stroke={c.accent}
            strokeWidth="2"
            opacity=".52"
          />
          {lines.map((_, i) => (
            <path
              key={i}
              d={`M${b.x + inset} ${t.rect.y + (i + 0.88) * t.leading}h${b.w - 2 * inset}`}
              stroke={c.muted}
              opacity=".3"
            />
          ))}
          <rect
            x={x}
            y={y + 0.8 * t.leading}
            width={t.fontSize * 0.58}
            height="7"
            fill={c.accent}
          />
          <path
            d={`M${x} ${y + t.leading}v10h${t.fontSize * 0.58}v-10`}
            fill="none"
            stroke={c.accent}
            strokeWidth="2"
          />
        </svg>
        <TextBlock t={t} lines={lines} color={c.text} />
      </>
    );
  },
};
