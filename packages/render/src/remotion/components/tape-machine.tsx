import { readTape, tapeRun, tapeTimes, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import { chooseFont, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import {
  boxed,
  Drawing,
  Halo,
  headed,
  knock,
  Mark,
  mix,
  nowMs,
  phase,
  playhead,
  Stroke,
  useInk,
} from "./ink";
import { partWords } from "./words";

type Props = ComponentProps["tape_machine"];
function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens, language } = ctx;
  const portrait = stage.aspect === "9:16";
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const words = partWords(language);
  const n = p.rules.length;
  const columns = portrait ? (n > 4 ? 2 : 1) : n > 4 ? 4 : n;
  const rows = Math.ceil(n / columns);
  const rowH = Math.min(portrait ? 96 : 92, (body.h * 0.4) / rows - 12);
  const table = {
    h: rows * (rowH + 12) - 12,
    w: Math.min(body.w, columns * (portrait ? 560 : 440)),
  };
  const tableY = body.y + body.h - table.h;
  const room = tableY - 40 - body.y;
  const cell = Math.min(portrait ? 160 : 200, room * 0.42);
  const housing = { w: Math.max(cell * 1.7, 200), h: Math.min(cell * 1.02, room * 0.34) };
  const gap = Math.min(54, room * 0.09);
  const block = housing.h + gap + cell;
  const top = body.y + Math.max(0, (room - block) / 2);
  const cx = stage.width / 2;
  const tapeY = top + housing.h + gap;
  const states = [...new Set([p.start, p.halt, ...p.rules.flatMap((r) => [r.state, r.next])])];
  const window = {
    x: cx - housing.w * 0.36,
    y: top + housing.h * 0.2,
    w: housing.w * 0.72,
    h: housing.h * 0.58,
  };
  // Every state is set at one size, so the window does not change type as the machine runs.
  const longest = states.reduce((a, b) => (b.length > a.length ? b : a));
  texts.state = boxed(longest, window, tokens.fonts, {
    role: "mono",
    size: Math.floor(window.h * 0.86),
    lineHeight: 1.1,
    weight: 700,
    align: "center",
  });
  const side = { y: top, h: housing.h };
  const sideW = cx - housing.w / 2 - 40 - body.x;
  const stat = {
    role: "mono",
    size: portrait ? 40 : 46,
    minSize: 20,
    weight: 600,
    maxLines: 2,
  } as const;
  texts.steps = boxed(`${words.step} 00`, { ...side, x: body.x, w: sideW }, tokens.fonts, stat);
  texts.status = boxed(
    [words.running, words.halted].sort((a, b) => b.length - a.length)[0]!,
    { ...side, x: cx + housing.w / 2 + 40, w: body.x + body.w - cx - housing.w / 2 - 40 },
    tokens.fonts,
    { ...stat, align: "right" },
  );
  const colW = (table.w - (columns - 1) * 16) / columns;
  const tableX = body.x + (body.w - table.w) / 2;
  const cards = p.rules.map((r, i) => {
    const card = {
      x: tableX + (i % columns) * (colW + 16),
      y: tableY + Math.floor(i / columns) * (rowH + 12),
      w: colW,
      h: rowH,
    };
    return card;
  });
  // The rules read as one table, so all of them are set at the size the longest one needs.
  const cellsAt = (size: number) =>
    p.rules.flatMap((r, i) => {
      const card = cards[i]!;
      const spec = { role: "mono", size, minSize: 18, weight: 600 } as const;
      const when = { ...card, x: card.x + 18, w: colW * 0.38 - 18 };
      const then = { ...card, x: card.x + colW * 0.52, w: colW * 0.48 - 18 };
      return [
        [`when${i}`, boxed(`${r.state} ${r.read}`, when, tokens.fonts, spec)],
        [
          `then${i}`,
          boxed(`${r.write} ${r.move} ${r.next}`, then, tokens.fonts, { ...spec, align: "right" }),
        ],
      ] as [string, PlacedText][];
    });
  Object.assign(
    texts,
    Object.fromEntries(cellsAt(Math.min(...cellsAt(40).map(([, text]) => text.fontSize)))),
  );
  return { texts, cell, tapeY, cx, top, housing, window, cards };
}

export const tapeMachine: ComponentDef<"tape_machine"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, cell, tapeY, cx, top, housing, window, cards } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const words = partWords(ctx.language);
    const configs = tapeRun(props);
    const times = tapeTimes(props, ctx.actions ?? []);
    const { step, t } = playhead(times, nowMs(frame, ctx), props.msPerStep);
    const from = configs[Math.max(0, step)]!;
    const to = configs[Math.max(0, step + 1)]!;
    // Read, write, then move, in that order, inside every step.
    const wrote = step >= 0 && t >= 0.3;
    const slide = step < 0 ? 0 : phase(ctx, t, 0.45, 0.95);
    const head = step < 0 ? from.head : mix(from.head, to.head, slide);
    const shown = wrote ? to : from;
    const state = t > 0.7 ? to.state : from.state;
    const halted = step === times.length - 1 && t >= 1;
    const rule = step >= 0 && !halted ? from.rule : null;
    const symbol = chooseFont("0", "mono", 700, ctx.tokens.fonts);
    const seen = enter(frame, ctx.fps, ctx.tokens.motion);
    const { width } = ctx.stage;
    const reach = Math.ceil(width / 2 / cell) + 1;
    const middle = Math.round(head);
    const press = step >= 0 ? Math.max(0, 1 - Math.abs(t - 0.3) / 0.16) : 0;
    const bell = knock(frame, ctx, (times.at(-1) ?? 0) + props.msPerStep, 700);
    const active = halted ? ink.alt : c.accent;
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink} style={{ opacity: Math.min(1, seen * 1.6) }}>
          {/* The tape has no ends, so it runs off both sides of the frame. */}
          <rect x={0} y={tapeY - 13} width={width} height={cell + 26} fill={ink.tone("muted", 2)} />
          {Array.from({ length: 2 * reach + 1 }, (_, i) => middle - reach + i).map((n) => {
            const x = cx + (n - head) * cell;
            const value = readTape(shown.tape, n, props.blank);
            const here = n === (slide > 0.5 ? to.head : from.head);
            const filled = value !== props.blank;
            const written =
              wrote && n === from.head && step >= 0 ? 1 + 0.35 * (1 - phase(ctx, t, 0.3, 0.45)) : 1;
            return (
              <g key={n}>
                <rect
                  x={x - cell / 2 + 3}
                  y={tapeY}
                  width={cell - 6}
                  height={cell}
                  fill={c.surface}
                  stroke={c.text}
                  strokeWidth={2.5}
                />
                {filled && (
                  <rect
                    x={x - cell / 2 + 3}
                    y={tapeY}
                    width={cell - 6}
                    height={cell}
                    fill={ink.tone("accent", 2)}
                  />
                )}
                {[0.25, 0.75].map((k) => (
                  <g key={k} fill={c.background} stroke={c.text} strokeWidth={1.5}>
                    <circle cx={x - cell / 2 + cell * k} cy={tapeY - 6.5} r={3.6} />
                    <circle cx={x - cell / 2 + cell * k} cy={tapeY + cell + 6.5} r={3.6} />
                  </g>
                ))}
                {ink.hand === "print" && filled && (
                  <circle cx={x} cy={tapeY + cell / 2} r={cell * 0.33} fill={c.surface} />
                )}
                <Mark
                  x={x}
                  y={tapeY + cell / 2}
                  size={cell * 0.58 * written}
                  font={symbol}
                  color={here ? active : c.text}
                  opacity={filled || here ? 1 : 0.42}
                >
                  {value}
                </Mark>
              </g>
            );
          })}
          <path
            d={`M0 ${tapeY - 13}H${width}M0 ${tapeY + cell + 13}H${width}`}
            stroke={c.text}
            strokeWidth={3}
          />
          <Halo
            ink={ink}
            x={cx}
            y={top + housing.h / 2}
            r={housing.h * 0.75}
            color={active}
            power={halted ? Math.max(0.35, bell) : 0}
          />
          <path
            d={`M${cx - 26} ${top + housing.h}h52l-18 ${tapeY - top - housing.h - 12 + press * 10}h-16Z`}
            fill={active}
            stroke={c.text}
            strokeWidth={3}
          />
          <rect
            x={cx - housing.w / 2}
            y={top}
            width={housing.w}
            height={housing.h}
            rx={ctx.tokens.radius}
            fill={c.surface}
          />
          <rect
            x={cx - housing.w / 2}
            y={top}
            width={housing.w}
            height={housing.h}
            rx={ctx.tokens.radius}
            fill={ink.tone("text", 1)}
            stroke={c.text}
            strokeWidth={4}
          />
          <rect
            x={window.x}
            y={window.y}
            width={window.w}
            height={window.h}
            fill={c.background}
            stroke={active}
            strokeWidth={3}
          />
          {[-1, 1].map((s) => (
            <g
              key={s}
              transform={`translate(${cx + s * housing.w * 0.43} ${top + housing.h * 0.5}) rotate(${head * 90})`}
            >
              <circle r={housing.w * 0.045} fill={c.background} stroke={c.text} strokeWidth={3} />
              <path
                d={`M${-housing.w * 0.045} 0H${housing.w * 0.045}`}
                stroke={c.text}
                strokeWidth={3}
              />
            </g>
          ))}
          <Stroke
            ink={ink}
            d={`M${cx - cell / 2} ${tapeY - 1}h${cell}v${cell + 2}h${-cell}Z`}
            color={active}
            width={6}
            lit={0.8}
          />
          {cards.map((card, i) => {
            const on = i === rule;
            const p = enter(frame, ctx.fps, ctx.tokens.motion, i + 1);
            const [y, ax] = [card.y + card.h / 2, card.x + card.w * 0.4];
            return (
              <g key={i} opacity={p}>
                <rect
                  x={card.x}
                  y={card.y}
                  width={card.w}
                  height={card.h}
                  rx={Math.min(ctx.tokens.radius, card.h / 3)}
                  fill={on ? c.accent : c.surface}
                  stroke={on ? c.accent : c.muted}
                  strokeWidth={2.5}
                />
                <path
                  d={`M${ax} ${y}h${card.w * 0.1}m-11 -9l11 9l-11 9`}
                  fill="none"
                  stroke={on ? ink.onAccent : c.accent}
                  strokeWidth={4}
                />
              </g>
            );
          })}
        </Drawing>
        {Object.entries(texts).map(([key, text]) => {
          const at = Number(/\d+$/.exec(key)?.[0] ?? -1);
          const on = at >= 0 && at === rule;
          const lines =
            key === "state"
              ? [state]
              : key === "steps"
                ? [`${words.step} ${Math.max(0, step + 1)}`]
                : key === "status"
                  ? text.lines.length > 1 && !halted
                    ? undefined
                    : [halted ? words.halted : words.running]
                  : undefined;
          return (
            <TextBlock
              key={key}
              t={text}
              lines={lines}
              color={
                on
                  ? ink.onAccent
                  : key === "state" || (key === "status" && halted)
                    ? active
                    : key === "steps" || key === "status"
                      ? c.muted
                      : c.text
              }
              style={riseStyle(
                at >= 0 ? enter(frame, ctx.fps, ctx.tokens.motion, at + 1) : seen,
                at >= 0 ? 0 : 24,
              )}
            />
          );
        })}
      </>
    );
  },
};
