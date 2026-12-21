import { gearTimes, gearTurns, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import type { Rect } from "../../layout/safe-area";
import { chooseFont, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { gearOutline, gearWindows } from "./gear-shape";
import { boxed, Drawing, headed, Mark, nowMs, phase, pick, playhead, useInk } from "./ink";
import { partWords } from "./words";

type Props = ComponentProps["gear_train"];
interface Placed {
  x: number;
  y: number;
  /** Pitch radius. */
  r: number;
}

/**
 * Lay the train out so it fills its box: try a zigzag of every slope and keep
 * the one that allows the largest teeth with no two gears touching but neighbours.
 */
function train(p: Props, area: Rect, flip: number): { gears: Placed[]; m: number } {
  let best: { gears: Placed[]; m: number } = { gears: [], m: 0 };
  const angles = Array.from({ length: 13 }, (_, i) => ((i * 15 - 90) * Math.PI) / 180);
  const vertical = area.h > area.w * 1.15;
  for (const a of angles)
    for (const b of angles) {
      const gears: Placed[] = [];
      p.gears.forEach(({ teeth }, i) => {
        const last = gears.at(-1);
        if (!last) return gears.push({ x: 0, y: 0, r: teeth });
        const slope = (i % 2 ? a : b) * flip + (vertical ? Math.PI / 2 : 0);
        const reach = last.r + teeth;
        gears.push({
          x: last.x + reach * Math.cos(slope),
          y: last.y + reach * Math.sin(slope),
          r: teeth,
        });
      });
      const clash = gears.some((g, i) =>
        gears.slice(i + 2).some((h) => Math.hypot(g.x - h.x, g.y - h.y) < g.r + h.r + 5),
      );
      if (clash) continue;
      const lo = (k: "x" | "y") => Math.min(...gears.map((g) => g[k] - g.r - 1.6));
      const hi = (k: "x" | "y") => Math.max(...gears.map((g) => g[k] + g.r + 1.6));
      const [w, h] = [hi("x") - lo("x"), hi("y") - lo("y")];
      const m = Math.min(area.w / w, area.h / h, 14);
      if (m <= best.m) continue;
      const [ox, oy] = [
        area.x + (area.w - w * m) / 2 - lo("x") * m,
        area.y + (area.h - h * m) / 2 - lo("y") * m,
      ];
      best = { m, gears: gears.map((g) => ({ x: ox + g.x * m, y: oy + g.y * m, r: g.r * m })) };
    }
  return best;
}

function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens, language } = ctx;
  const portrait = stage.aspect === "9:16";
  const words = partWords(language);
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const n = p.gears.length;
  const rowH = portrait ? Math.min(84, (body.h * 0.4) / n) : Math.min(120, (body.h - 44) / n);
  const list: Rect = portrait
    ? { x: body.x, y: body.y + body.h - rowH * n - 40, w: body.w, h: rowH * n }
    : {
        x: body.x + body.w * 0.64,
        y: body.y + (body.h - 40 - rowH * n) / 2,
        w: body.w * 0.36,
        h: rowH * n,
      };
  const area: Rect = portrait ? { ...body, h: list.y - body.y - 24 } : { ...body, w: body.w * 0.6 };
  p.gears.forEach((g, i) => {
    const y = list.y + i * rowH;
    const text = { x: list.x + 74, w: list.w * 0.56 - 74 };
    texts[`label${i}`] = boxed(g.label, { ...text, y: y + 4, h: rowH * 0.54 - 4 }, tokens.fonts, {
      role: "body",
      size: 38,
      minSize: 16,
      weight: 700,
      valign: "bottom",
      lineHeight: 1.1,
      keepWords: false,
    });
    texts[`teeth${i}`] = boxed(
      words.teeth(g.teeth),
      { ...text, y: y + rowH * 0.54, h: rowH * 0.4 },
      tokens.fonts,
      { role: "mono", size: 28, minSize: 14, weight: 500, valign: "top", lineHeight: 1.1 },
    );
    texts[`turns${i}`] = boxed(
      "00.00",
      { x: list.x + list.w * 0.58, y: y + 4, w: list.w * 0.42, h: rowH - 8 },
      tokens.fonts,
      { role: "mono", size: 56, minSize: 22, weight: 700, align: "right", tabular: true },
    );
  });
  const small = { role: "mono", size: 26, minSize: 16, weight: 500 } as const;
  texts.unit = boxed(
    words.turns,
    { x: list.x + list.w * 0.58, y: list.y + list.h + 4, w: list.w * 0.42, h: 36 },
    tokens.fonts,
    { ...small, align: "right" },
  );
  texts.tag = boxed(
    words.illustration,
    { x: body.x, y: body.y + body.h - 36, w: body.w * 0.4, h: 36 },
    tokens.fonts,
    small,
  );
  return {
    texts,
    list,
    rowH,
    ...train(p, { ...area, h: area.h - (portrait ? 0 : 44) }, pick(ctx, 2) ? 1 : -1),
  };
}

export const gearTrain: ComponentDef<"gear_train"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, list, rowH, gears, m } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const times = gearTimes(props, ctx.actions ?? []);
    const { step, t } = playhead(times, nowMs(frame, ctx), props.msPerStep);
    const teeth = step < 0 ? 0 : (step + phase(ctx, t, 0, 0.8)) * props.teethPerStep;
    const turns = gearTurns(props, teeth);
    const font = chooseFont("A", "mono", 700, ctx.tokens.fonts);
    const { motion } = ctx.tokens;
    // Each gear starts with a gap facing its neighbour's tooth, and then both pass the same teeth.
    const rest = [0];
    gears.slice(1).forEach((g, i) => {
      const before = gears[i]!;
      const toward = Math.atan2(g.y - before.y, g.x - before.x);
      const [n0, n1] = [props.gears[i]!.teeth, props.gears[i + 1]!.teeth];
      rest.push(toward + Math.PI + Math.PI / n1 - ((rest[i]! - toward) * n0) / n1);
    });
    const colors = [c.accent, c.text, ink.alt, c.muted, c.accent];
    const tones = ["accent", "text", "alt", "muted", "accent"] as const;
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          {gears.map((g, i) => {
            const n = props.gears[i]!.teeth;
            const angle = (rest[i]! + turns[i]! * 2 * Math.PI) * (180 / Math.PI);
            const p = enter(frame, ctx.fps, motion, i);
            const shape = gearOutline(n, m) + gearWindows(n, m);
            const color = colors[i]!;
            const hub = Math.max(20, g.r * 0.2);
            return (
              <g key={i} opacity={p}>
                <g transform={`translate(${g.x} ${g.y}) rotate(${angle})`}>
                  <path d={shape} fill={c.background} fillRule="evenodd" />
                  <path
                    d={shape}
                    fill={ink.tone(tones[i]!, 2)}
                    fillRule="evenodd"
                    stroke={color}
                    strokeWidth={3}
                    strokeLinejoin="round"
                  />
                  <circle
                    r={g.r * 0.84}
                    fill="none"
                    stroke={color}
                    strokeWidth={1.8}
                    opacity={0.7}
                  />
                  {/* One marked tooth, so a whole turn can be counted by eye. */}
                  <circle
                    cx={g.r * 0.9}
                    r={Math.max(4, m * 0.7)}
                    fill={ink.alt}
                    stroke={c.background}
                    strokeWidth={2}
                  />
                </g>
                <circle
                  cx={g.x}
                  cy={g.y}
                  r={hub}
                  fill={c.background}
                  stroke={color}
                  strokeWidth={4}
                />
                <Mark x={g.x} y={g.y} size={hub * 1.05} font={font} color={color}>
                  {"ABCDE"[i]!}
                </Mark>
              </g>
            );
          })}
          {props.gears.map((_, i) => {
            const y = list.y + i * rowH;
            return (
              <g key={i} opacity={enter(frame, ctx.fps, motion, i + 1)}>
                <path
                  d={`M${list.x} ${y + rowH}h${list.w}`}
                  stroke={c.muted}
                  strokeWidth={1.5}
                  opacity={0.6}
                />
                <circle
                  cx={list.x + 30}
                  cy={y + rowH / 2}
                  r={24}
                  fill="none"
                  stroke={colors[i]}
                  strokeWidth={4}
                />
                <Mark x={list.x + 30} y={y + rowH / 2} size={26} font={font} color={colors[i]!}>
                  {"ABCDE"[i]!}
                </Mark>
              </g>
            );
          })}
        </Drawing>
        {Object.entries(texts).map(([key, text]) => {
          const i = Number(/\d$/.exec(key)?.[0] ?? 0);
          return (
            <TextBlock
              key={key}
              t={text}
              lines={key.startsWith("turns") ? [Math.abs(turns[i]!).toFixed(2)] : undefined}
              color={
                key.startsWith("teeth") || key === "tag" || key === "unit"
                  ? c.muted
                  : key.startsWith("turns")
                    ? c.accent
                    : c.text
              }
              style={riseStyle(enter(frame, ctx.fps, motion, i + 1), 20)}
            />
          );
        })}
      </>
    );
  },
};
