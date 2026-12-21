import { machineSteps, machineTimes, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import type { Rect } from "../../layout/safe-area";
import type { PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { boxed, Drawing, Halo, headed, nowMs, phase, pick, playhead, Stroke, useInk } from "./ink";

type Props = ComponentProps["state_machine"];
interface Point {
  x: number;
  y: number;
}
type Curve = [Point, Point, Point, Point];
const along = ([a, b, c, d]: Curve, t: number): Point => {
  const u = 1 - t;
  const f = (k: "x" | "y") =>
    u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k];
  return { x: f("x"), y: f("y") };
};
const path = ([a, b, c, d]: Curve) => `M${a.x} ${a.y}C${b.x} ${b.y} ${c.x} ${c.y} ${d.x} ${d.y}`;
/** The area two boxes share. */
const shared = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens } = ctx;
  const portrait = stage.aspect === "9:16";
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  // What the machine reads, as a strip of cards along the top.
  const stripH = Math.min(portrait ? 74 : 76, body.h * 0.13);
  const slot = Math.min(portrait ? 150 : 150, body.w / p.inputs.length);
  const stripX = body.x + (body.w - slot * p.inputs.length) / 2;
  const cards = p.inputs.map((on, i) => {
    const card = { x: stripX + i * slot + 4, y: body.y, w: slot - 8, h: stripH };
    texts[`input${i}`] = boxed(on, { ...card, x: card.x + 4, w: card.w - 8 }, tokens.fonts, {
      role: "mono",
      size: 38,
      minSize: 12,
      weight: 600,
      align: "center",
      keepWords: false,
      maxLines: 2,
      lineHeight: 1.1,
    });
    return card;
  });
  const area = { x: body.x, y: body.y + stripH + 30, w: body.w, h: body.h - stripH - 30 };
  const n = p.states.length;
  const node = {
    w: Math.min(portrait ? 230 : n < 4 ? 360 : 270, area.w * 0.27),
    h: Math.min(portrait ? 112 : n < 4 ? 160 : 112, area.h * (n < 4 ? 0.26 : 0.2)),
  };
  // A loop from a state to itself stands above or below it, so the ring leaves room for one.
  const loop = p.transitions.some((q) => q.from === q.to) ? node.h * 0.95 : 0;
  const rx = Math.min((area.w - node.w) / 2 - 8, portrait ? 999 : 640);
  const ry = (area.h - node.h) / 2 - loop - 4;
  const centre = { x: area.x + area.w / 2, y: area.y + area.h / 2 };
  const turn = n === 2 ? Math.PI : -Math.PI / 2 + (n % 2 === 0 ? Math.PI / n : 0);
  const spin = pick(ctx, 2) ? 1 : -1;
  const nodes = p.states.map((name, i) => {
    const a = turn + (spin * i * 2 * Math.PI) / n;
    const at = { x: centre.x + rx * Math.cos(a), y: centre.y + ry * Math.sin(a) };
    texts[`state${i}`] = boxed(
      name,
      { x: at.x - node.w / 2 + 16, y: at.y - node.h / 2 + 8, w: node.w - 32, h: node.h - 16 },
      tokens.fonts,
      {
        role: "display",
        size: n < 4 ? 62 : 42,
        minSize: 16,
        weight: 700,
        maxLines: 2,
        lineHeight: 1.05,
        align: "center",
      },
    );
    return at;
  });
  const boxes: Rect[] = nodes.map((q) => ({
    x: q.x - node.w / 2 - 6,
    y: q.y - node.h / 2 - 6,
    w: node.w + 12,
    h: node.h + 12,
  }));
  /** Where a line from a state's centre leaves its rounded box. */
  const edge = (q: Point, toward: Point) => {
    const [dx, dy] = [toward.x - q.x, toward.y - q.y];
    const k = 1 / Math.max(Math.abs(dx) / (node.w / 2 + 6), Math.abs(dy) / (node.h / 2 + 6), 1e-6);
    return { x: q.x + dx * k, y: q.y + dy * k };
  };
  const arrows: { curve: Curve; key: string }[] = [];
  const pairs = [...new Set(p.transitions.map((q) => q.from + "\u0000" + q.to))];
  for (const key of pairs) {
    const [from, to] = key.split("\u0000").map((s) => p.states.indexOf(s)) as [number, number];
    const [a, b] = [nodes[from]!, nodes[to]!];
    let curve: Curve;
    if (from === to) {
      const up = a.y <= centre.y ? -1 : 1;
      const y = a.y + (up * node.h) / 2 + up * 6;
      const reach = loop * 1.28 * up;
      curve = [
        { x: a.x - node.w * 0.2, y },
        { x: a.x - node.w * 0.34, y: y + reach },
        { x: a.x + node.w * 0.34, y: y + reach },
        { x: a.x + node.w * 0.2, y },
      ];
    } else {
      const far = Math.hypot(b.x - a.x, b.y - a.y);
      const both = pairs.includes(p.states[to] + "\u0000" + p.states[from]);
      const bulge = both ? Math.min(n < 4 ? 130 : 74, far * 0.2) : Math.min(26, far * 0.06);
      const off = { x: (-(b.y - a.y) / far) * bulge, y: ((b.x - a.x) / far) * bulge };
      const mid = (t: number) => ({
        x: a.x + (b.x - a.x) * t + off.x * 1.5,
        y: a.y + (b.y - a.y) * t + off.y * 1.5,
      });
      const [m1, m2] = [mid(0.34), mid(0.66)];
      curve = [edge(a, m1), m1, m2, edge(b, m2)];
    }
    const label = p.transitions
      .filter((q) => q.from + "\u0000" + q.to === key)
      .map((q) => q.on)
      .join(", ");
    const size = {
      w: Math.min(portrait ? 170 : 220, Math.max(56, label.length * 22 + 16)),
      h: portrait ? 42 : 44,
    };
    // Slide the label along its own arrow, then off to either side, until it is clear of
    // everything placed before it. Failing that, take the spot that covers least.
    const spots = [0, 1, -1, 2, -2, 3, -3, 4, -4].flatMap((side) =>
      [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74].flatMap((t) =>
        [0, 1, -1].map((shift) => {
          const at = along(curve, t);
          const [x, y] = [at.x - size.w / 2 + (shift * size.w) / 2, at.y - size.h / 2 + side * 24];
          return {
            x: Math.max(area.x, Math.min(area.x + area.w - size.w, x)),
            y: Math.max(area.y, Math.min(area.y + area.h - size.h, y)),
            ...size,
          };
        }),
      ),
    );
    const cover = (s: Rect) => boxes.reduce((sum, q) => sum + shared(s, q), 0);
    const spot =
      spots.find((s) => cover(s) === 0) ??
      spots.reduce((best, s) => (cover(s) < cover(best) ? s : best));
    boxes.push(spot);
    texts[`arrow${arrows.length}`] = boxed(label, spot, tokens.fonts, {
      role: "mono",
      size: 32,
      minSize: 13,
      weight: 600,
      align: "center",
      keepWords: false,
      maxLines: 2,
      lineHeight: 1.05,
    });
    arrows.push({ curve, key });
  }
  return { texts, nodes, node, arrows, cards };
}

export const stateMachine: ComponentDef<"state_machine"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, nodes, node, arrows, cards } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const steps = machineSteps(props);
    const times = machineTimes(props, ctx.actions ?? []);
    const { step, t } = playhead(times, nowMs(frame, ctx), props.msPerStep);
    const go = phase(ctx, t, 0, 0.6);
    const taken = step >= 0 ? props.transitions[steps[step]!]! : undefined;
    const moving = taken !== undefined && go < 1;
    const here = taken ? (go < 1 ? undefined : taken.to) : props.start;
    const key = taken && taken.from + "\u0000" + taken.to;
    const { motion } = ctx.tokens;
    const done = step === times.length - 1 && go >= 1;
    const accepted = done && props.accept.includes(taken!.to);
    const color = accepted ? ink.good : c.accent;
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          {cards.map((card, i) => (
            <rect
              key={i}
              x={card.x}
              y={card.y + (i === step && !done ? -5 : 0)}
              width={card.w}
              height={card.h}
              fill={i === step ? c.accent : c.surface}
              stroke={i <= step ? c.accent : c.muted}
              strokeWidth={2.5}
              opacity={enter(frame, ctx.fps, motion, i * 0.5) * (i < step ? 0.55 : 1)}
            />
          ))}
          {arrows.map(({ curve, key: k }, i) => {
            const drawn = enter(frame, ctx.fps, motion, nodes.length * 0.6 + i * 0.7, 120);
            const on = k === key && moving;
            const tip = curve[3];
            const back = along(curve, 0.93);
            const a = (Math.atan2(tip.y - back.y, tip.x - back.x) * 180) / Math.PI;
            const stroke = on ? c.accent : c.muted;
            return (
              <g key={k}>
                <Stroke
                  ink={ink}
                  d={path(curve)}
                  color={stroke}
                  width={on ? 6 : 3.5}
                  lit={on ? 1 : 0}
                  offset={1 - drawn}
                />
                <path
                  d="M4 0L-20 -11L-14 0L-20 11Z"
                  transform={`translate(${tip.x} ${tip.y}) rotate(${a})`}
                  fill={stroke}
                  opacity={drawn >= 1 ? 1 : 0}
                />
              </g>
            );
          })}
          {nodes.map((q, i) => {
            const on = props.states[i] === here;
            const p = enter(frame, ctx.fps, motion, i * 0.6);
            const round = { rx: node.h / 2, ry: node.h / 2 };
            const rect = {
              x: q.x - node.w / 2,
              y: q.y - node.h / 2,
              width: node.w,
              height: node.h,
            };
            return (
              <g key={i} opacity={p}>
                {on && (
                  <Halo ink={ink} x={q.x} y={q.y} r={node.w * 0.5} color={color} power={0.8} />
                )}
                <rect
                  {...rect}
                  {...round}
                  fill={on ? color : c.surface}
                  stroke={on ? color : c.text}
                  strokeWidth={4}
                />
                {!on && <rect {...rect} {...round} fill={ink.tone("muted", 1)} />}
                {props.accept.includes(props.states[i]!) && (
                  <rect
                    x={rect.x + 8}
                    y={rect.y + 8}
                    width={rect.width - 16}
                    height={rect.height - 16}
                    rx={node.h / 2 - 8}
                    fill="none"
                    stroke={on ? ink.onAccent : c.text}
                    strokeWidth={2.5}
                  />
                )}
              </g>
            );
          })}
          {arrows.map((_, i) => {
            const l = texts[`arrow${i}`]!;
            return (
              <rect
                key={i}
                x={l.rect.x + (l.rect.w - l.width) / 2 - 8}
                y={l.rect.y}
                width={l.width + 16}
                height={l.rect.h}
                fill={c.background}
                opacity={enter(frame, ctx.fps, motion, nodes.length * 0.6 + i * 0.7, 300) * 0.94}
              />
            );
          })}
          {moving &&
            (() => {
              const q = along(arrows.find((a) => a.key === key)!.curve, go);
              return (
                <g>
                  <Halo ink={ink} x={q.x} y={q.y} r={18} color={c.accent} />
                  <circle
                    cx={q.x}
                    cy={q.y}
                    r={16}
                    fill={c.accent}
                    stroke={c.background}
                    strokeWidth={4}
                  />
                </g>
              );
            })()}
        </Drawing>
        {Object.entries(texts).map(([k, text]) => {
          const i = Number(/\d+$/.exec(k)?.[0] ?? 0);
          const on = k.startsWith("state")
            ? props.states[i] === here
            : k.startsWith("input") && i === step;
          const arrow = k.startsWith("arrow");
          return (
            <TextBlock
              key={k}
              t={text}
              color={
                on ? ink.onAccent : arrow && arrows[i]!.key === key && moving ? c.accent : c.text
              }
              style={riseStyle(
                enter(
                  frame,
                  ctx.fps,
                  motion,
                  arrow ? nodes.length * 0.6 + i * 0.7 : i * 0.6,
                  arrow ? 300 : 0,
                ),
                0,
              )}
            />
          );
        })}
      </>
    );
  },
};
