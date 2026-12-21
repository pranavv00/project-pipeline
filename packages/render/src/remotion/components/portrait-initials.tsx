import { portraitTimes, type ComponentProps } from "@studio/core";
import { random, useCurrentFrame } from "remotion";
import { shift, stack, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { boxed, Drawing, Stroke, useInk } from "./ink";
import { initialsOf, Medallion } from "./medallion";

type Props = ComponentProps["portrait_initials"];
function layout(p: Props, { stage, tokens }: SceneContext) {
  const b = stage.content;
  const portrait = stage.aspect === "9:16";
  const n = p.people.length;
  const cell = portrait ? { w: b.w, h: b.h / n } : { w: b.w / n, h: b.h };
  const d = portrait ? Math.min(cell.h * 0.82, b.w * 0.36) : Math.min(cell.w * 0.76, b.h * 0.56);
  const texts: Record<string, PlacedText> = {};
  const seals = p.people.map((person, i) => {
    const x = portrait ? b.x + d / 2 : b.x + cell.w * (i + 0.5);
    const y = portrait ? b.y + cell.h * (i + 0.5) : b.y + d / 2 + 6;
    texts[`initials${i}`] = boxed(
      initialsOf(person.name),
      { x: x - d * 0.34, y: y - d * 0.33, w: d * 0.68, h: d * 0.66 },
      tokens.fonts,
      { role: "serif", size: Math.floor(d * 0.36), lineHeight: 1.05, align: "center" },
    );
    const area = portrait
      ? { x: b.x + d + 44, y: b.y + cell.h * i + 8, w: b.w - d - 44, h: cell.h - 16 }
      : { x: b.x + cell.w * i + 18, y: b.y + d + 34, w: cell.w - 36, h: b.h - d - 34 };
    const align = portrait ? "left" : "center";
    const { texts: words } = stack(
      [
        {
          key: `name${i}`,
          spec: {
            text: person.name,
            role: "serif",
            size: n === 2 ? 80 : n === 3 ? 64 : 56,
            minSize: 24,
            weight: 600,
            lineHeight: 1.08,
            maxLines: 3,
            keepWords: true,
            align,
          },
          gapAfter: 12,
        },
        {
          key: `dates${i}`,
          spec: {
            text: person.dates,
            role: "mono",
            size: 32,
            minSize: 18,
            weight: 600,
            lineHeight: 1.25,
            maxLines: 2,
            align,
          },
          gapAfter: 10,
        },
        {
          key: `role${i}`,
          spec: {
            text: person.role,
            role: "body",
            size: 32,
            minSize: 18,
            weight: 500,
            lineHeight: 1.25,
            maxLines: 3,
            align,
          },
        },
      ],
      area,
      tokens.fonts,
      portrait ? "center" : "top",
    );
    Object.assign(texts, words);
    return { x, y };
  });
  // Short names leave room below, so the whole group sits in the middle of it.
  const foot = Math.max(...Object.values(texts).map((t) => t.rect.y + t.height));
  const down = portrait ? 0 : Math.max(0, Math.floor((b.y + b.h - foot) / 2));
  return {
    texts: Object.fromEntries(Object.entries(texts).map(([key, t]) => [key, shift(t, 0, down)])),
    seals: seals.map(({ x, y }) => ({ x, y: y + down })),
    d,
  };
}

export const portraitInitials: ComponentDef<"portrait_initials"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, seals, d } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { motion } = ctx.tokens;
    const times = portraitTimes(props, ctx.actions ?? []);
    const seen = times.map((ms) => enter(frame, ctx.fps, motion, 0, ms));
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          {seals.slice(1).map((to, i) => {
            // A thread from each seal to the next, drawn as the next person arrives.
            const from = seals[i]!;
            const r = d / 2 + 8;
            const line =
              from.y === to.y
                ? `M${from.x + r} ${from.y}H${to.x - r}`
                : `M${from.x} ${from.y + r}V${to.y - r}`;
            const room = from.y === to.y ? to.x - from.x : to.y - from.y;
            return (
              room > 2 * r + 6 && (
                <Stroke
                  key={i}
                  ink={ink}
                  d={line}
                  color={ink.c.accent}
                  width={3}
                  lit={0.5}
                  offset={1 - seen[i + 1]!}
                />
              )
            );
          })}
          {seals.map(({ x, y }, i) => {
            const r = random(`${ctx.seed ?? 0}/${i}`);
            return (
              <g key={i} opacity={seen[i]}>
                <circle cx={x} cy={y} r={d * 0.37} fill={ink.tone("accent", 1)} />
                <circle cx={x} cy={y} r={d * 0.31} fill={ink.c.background} />
                <Medallion
                  x={x}
                  y={y}
                  d={d}
                  turn={(r - 0.5) * 40}
                  progress={seen[i]!}
                  color={ink.c.accent}
                  petals={[96, 60, 72, 48][(i + Math.floor(r * 4)) % 4]}
                />
              </g>
            );
          })}
        </Drawing>
        {Object.entries(texts).map(([key, t]) => {
          const i = Number(key.at(-1));
          const seal = key.startsWith("initials");
          return (
            <TextBlock
              key={key}
              t={t}
              color={
                seal || key.startsWith("dates")
                  ? ink.c.accent
                  : key.startsWith("role")
                    ? ink.c.muted
                    : ink.c.text
              }
              style={riseStyle(
                seal ? seen[i]! : enter(frame, ctx.fps, motion, 1, times[i]!),
                seal ? 0 : 26,
              )}
            />
          );
        })}
      </>
    );
  },
};
