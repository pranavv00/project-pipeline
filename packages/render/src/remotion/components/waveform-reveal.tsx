import { waveBreaksAt, WAVE_BREAK_MS, type ComponentProps } from "@studio/core";
import { random, useCurrentFrame } from "remotion";
import type { ComponentDef, SceneContext } from "../component-types";
import { TextBlock } from "../ui";
import { boxed, Drawing, knock, nowMs, phase, useInk } from "./ink";

type Props = ComponentProps["waveform_reveal"];
const SLICES = 11;

function layout(p: Props, { stage, tokens }: SceneContext) {
  const b = stage.content;
  const word = boxed(p.word, { ...b, h: b.h * 0.7 }, tokens.fonts, {
    role: "display",
    size: stage.aspect === "9:16" ? 230 : 300,
    minSize: 60,
    weight: 800,
    maxLines: 2,
    lineHeight: 1,
    uppercase: true,
    align: "center",
  });
  return { texts: { word } };
}

export const waveformReveal: ComponentDef<"waveform_reveal"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { word } = layout(props, ctx).texts;
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const b = ctx.stage.content;
    const breaks = waveBreaksAt(props, ctx.actions ?? []);
    const t = Math.max(0, Math.min(1, (nowMs(frame, ctx) - breaks) / WAVE_BREAK_MS));
    const landed = knock(frame, ctx, breaks + WAVE_BREAK_MS);
    // The wave settles under the word: the same voice goes on speaking.
    const settle = phase(ctx, t, 0.35, 1);
    const cy = b.y + b.h * (0.5 + 0.37 * settle);
    const tall = b.h * (0.84 - 0.66 * settle);
    const half = ctx.stage.aspect === "9:16" ? 24 : 44;
    const pitch = b.w / (2 * half + 1);
    const broken = t > 0 && t < 1;
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          <path
            d={`M${b.x} ${cy}h${b.w}`}
            stroke={c.muted}
            strokeWidth={2}
            strokeDasharray="2 10"
            strokeLinecap="round"
          />
          {/* This instant is in the middle; older sound runs outward to both sides. */}
          {Array.from({ length: 2 * half + 1 }, (_, i) => {
            const age = Math.abs(i - half);
            const level = props.levels[frame - age] ?? 0;
            const h = Math.max(pitch * 0.34, level * tall * (1 - (age / half) * 0.35));
            const jump = broken
              ? (random(`${ctx.seed ?? 0}/${Math.floor(frame / 2)}/${i >> 2}`) - 0.5) *
                150 *
                (1 - t)
              : 0;
            const x = b.x + (i + 0.5) * pitch;
            const bar = { x: x - pitch * 0.3, width: pitch * 0.6, rx: pitch * 0.3 };
            const lit = ink.hand === "glow" || ink.hand === "screen";
            const color = age < 3 ? ink.alt : c.accent;
            return (
              <g key={i} transform={`translate(0 ${jump})`} fill={color}>
                {lit && (
                  <rect
                    {...bar}
                    x={x - pitch * 0.5}
                    width={pitch}
                    rx={pitch / 2}
                    y={cy - h / 2 - 9}
                    height={h + 18}
                    opacity={0.16}
                  />
                )}
                <rect {...bar} y={cy - h / 2} height={h} opacity={1 - (age / half) * 0.55} />
              </g>
            );
          })}
        </Drawing>
        {t > 0 &&
          Array.from({ length: SLICES }, (_, i) => {
            const shake = random(`${ctx.seed ?? 0}/s${i}/${Math.floor(frame / 2)}`) - 0.5;
            const on = random(`${ctx.seed ?? 0}/on${i}`) * 0.55 <= t;
            const inset = `${(i * 100) / SLICES}% -20% ${100 - ((i + 1) * 100) / SLICES - 0.2}% -20%`;
            return (
              on && (
                <TextBlock
                  key={i}
                  t={word}
                  color={broken && i % 3 === 0 ? ink.alt : c.text}
                  style={{
                    clipPath: `inset(${inset})`,
                    transform: `translateX(${broken ? shake * 520 * (1 - t) : 0}px) scale(${1 + landed * 0.04})`,
                  }}
                />
              )
            );
          })}
      </>
    );
  },
};
