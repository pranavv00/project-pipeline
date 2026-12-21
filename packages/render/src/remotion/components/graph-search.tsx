import { useMemo } from "react";
import { gridSearch, PATH_DRAWS_MS, searchTimes, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import type { Rect } from "../../layout/safe-area";
import { chooseFont, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { between, enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { boxed, Drawing, Halo, headed, Mark, nowMs, Stroke, useInk } from "./ink";
import { partWords } from "./words";

type Props = ComponentProps["graph_search"];
const STATS = ["checked", "waiting", "shortest"] as const;

function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens, language } = ctx;
  const portrait = stage.aspect === "9:16";
  const words = partWords(language);
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const panel: Rect = portrait
    ? { x: body.x, y: body.y + body.h - 170, w: body.w, h: 170 }
    : { x: body.x + body.w * 0.78, y: body.y, w: body.w * 0.22, h: body.h };
  const area: Rect = portrait ? { ...body, h: body.h - 200 } : { ...body, w: body.w * 0.75 };
  const [rows, cols] = [p.map.length, p.map[0]!.length];
  const cell = Math.min(area.w / cols, area.h / rows, 110);
  const grid = {
    x: area.x + (portrait ? (area.w - cell * cols) / 2 : 0),
    y: area.y + (area.h - cell * rows) / 2,
    cell,
  };
  // On a wide frame the counts stand right beside the map, however wide the map is.
  const left = portrait ? panel.x : Math.min(panel.x, grid.x + cell * cols + 70);
  const slot = portrait
    ? { w: panel.w / 3, h: panel.h }
    : { w: body.x + body.w - left, h: Math.min(200, panel.h / 3) };
  const top = portrait ? panel.y : body.y + (body.h - slot.h * 3) / 2;
  STATS.forEach((key, i) => {
    const at = portrait ? { x: left + i * slot.w, y: top } : { x: left, y: top + i * slot.h };
    texts[key] = boxed("000", { ...at, w: slot.w - 14, h: slot.h * 0.56 }, tokens.fonts, {
      role: "display",
      size: 104,
      minSize: 34,
      weight: 800,
      lineHeight: 1,
      valign: "bottom",
      tabular: true,
    });
    texts[`${key}Name`] = boxed(
      words[key],
      { ...at, y: at.y + slot.h * 0.58, w: slot.w - 14, h: slot.h * 0.4 },
      tokens.fonts,
      {
        role: "mono",
        size: 28,
        minSize: 16,
        weight: 500,
        valign: "top",
        maxLines: 2,
        lineHeight: 1.15,
      },
    );
  });
  return { texts, grid };
}

export const graphSearch: ComponentDef<"graph_search"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, grid } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const { grid: map, run } = useMemo(() => gridSearch(props), [props]);
    const { cells, pathMs } = searchTimes(props, ctx.actions ?? []);
    const ms = nowMs(frame, ctx);
    const closedCount = cells.filter((at) => at <= ms).length;
    const closedAt = useMemo(() => new Map(run.closed.map((cell, i) => [cell, i])), [run]);
    const found = between(frame, ctx.fps, ctx.tokens.motion, pathMs, pathMs + PATH_DRAWS_MS);
    const { motion } = ctx.tokens;
    const font = chooseFont("A", "mono", 700, ctx.tokens.fonts);
    const s = grid.cell;
    const at = (cell: number) => ({
      x: grid.x + (cell % map.cols) * s,
      y: grid.y + Math.floor(cell / map.cols) * s,
    });
    const mid = (cell: number) => ({ x: at(cell).x + s / 2, y: at(cell).y + s / 2 });
    const open = [...run.openedAt].filter(
      ([cell, when]) =>
        when <= closedCount && (closedAt.get(cell) ?? Infinity) >= closedCount && closedCount > 0,
    );
    const path = run.path!;
    const route = `M${path
      .map(mid)
      .map((q) => `${q.x} ${q.y}`)
      .join("L")}`;
    const seen = enter(frame, ctx.fps, motion);
    const [w, h] = [map.cols * s, map.rows * s];
    const now = closedCount ? run.closed[closedCount - 1]! : map.start;
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          <g opacity={seen}>
            <rect x={grid.x} y={grid.y} width={w} height={h} fill={c.surface} />
            {run.closed.slice(0, closedCount).map((cell, i) => {
              const age = (ms - cells[i]!) / 260;
              const q = at(cell);
              const grow = Math.min(1, 0.4 + age * 0.6);
              return (
                <rect
                  key={cell}
                  x={q.x + (s * (1 - grow)) / 2}
                  y={q.y + (s * (1 - grow)) / 2}
                  width={s * grow}
                  height={s * grow}
                  fill={ink.tone("accent", age < 1 ? 3 : 2)}
                />
              );
            })}
            {open.map(([cell]) => {
              const q = at(cell);
              const inset = s * 0.14;
              return (
                <rect
                  key={cell}
                  x={q.x + inset}
                  y={q.y + inset}
                  width={s - 2 * inset}
                  height={s - 2 * inset}
                  rx={Math.min(ctx.tokens.radius, s * 0.2)}
                  fill="none"
                  stroke={ink.alt}
                  strokeWidth={Math.max(3, s * 0.06)}
                />
              );
            })}
            <path
              d={[
                ...Array.from(
                  { length: map.cols + 1 },
                  (_, i) => `M${grid.x + i * s} ${grid.y}v${h}`,
                ),
                ...Array.from(
                  { length: map.rows + 1 },
                  (_, i) => `M${grid.x} ${grid.y + i * s}h${w}`,
                ),
              ].join("")}
              stroke={c.muted}
              strokeWidth={1.2}
              opacity={0.38}
            />
            {[...map.walls].map((cell) => {
              const q = at(cell);
              const lift = s * 0.12;
              // A block with a lit top and a shaded foot.
              return (
                <g key={cell}>
                  <rect x={q.x} y={q.y} width={s} height={s} fill={c.text} />
                  <rect
                    x={q.x + 2}
                    y={q.y + 2}
                    width={s - 4}
                    height={s - lift - 2}
                    fill={ink.hand === "print" ? c.surface : c.muted}
                    opacity={ink.hand === "print" ? 0.26 : 0.55}
                  />
                </g>
              );
            })}
            <rect
              x={grid.x}
              y={grid.y}
              width={w}
              height={h}
              fill="none"
              stroke={c.text}
              strokeWidth={4}
            />
          </g>
          {found === 0 && closedCount > 0 && (
            <Halo ink={ink} x={mid(now).x} y={mid(now).y} r={s * 0.34} color={c.accent} />
          )}
          {found > 0 && (
            <>
              <path
                d={route}
                fill="none"
                stroke={c.background}
                strokeWidth={s * 0.42}
                strokeLinejoin="round"
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray="1 1"
                strokeDashoffset={1 - found}
              />
              <Stroke ink={ink} d={route} color={c.accent} width={s * 0.24} offset={1 - found} />
            </>
          )}
          {(["start", "goal"] as const).map((key) => {
            const q = mid(map[key]);
            const goal = key === "goal";
            const color = goal ? ink.alt : c.accent;
            return (
              <g key={key} opacity={seen}>
                {goal && (
                  <Halo
                    ink={ink}
                    x={q.x}
                    y={q.y}
                    r={s * 0.4}
                    color={color}
                    power={found >= 1 ? 1 : 0.35}
                  />
                )}
                <circle
                  cx={q.x}
                  cy={q.y}
                  r={s * 0.4}
                  fill={color}
                  stroke={c.background}
                  strokeWidth={3}
                />
                <Mark
                  x={q.x}
                  y={q.y}
                  size={s * 0.46}
                  font={font}
                  color={goal ? ink.onAlt : ink.onAccent}
                >
                  {goal ? "B" : "A"}
                </Mark>
              </g>
            );
          })}
        </Drawing>
        {Object.entries(texts).map(([key, text], i) => {
          const value =
            key === "checked"
              ? closedCount
              : key === "waiting"
                ? open.length
                : key === "shortest"
                  ? found > 0
                    ? Math.round(found * (path.length - 1))
                    : "–"
                  : undefined;
          return (
            <TextBlock
              key={key}
              t={text}
              lines={value === undefined ? undefined : [String(value)]}
              color={
                key === "title"
                  ? c.text
                  : key === "waiting"
                    ? ink.alt
                    : key.endsWith("Name")
                      ? c.muted
                      : c.accent
              }
              style={riseStyle(enter(frame, ctx.fps, motion, i * 0.5), 18)}
            />
          );
        })}
      </>
    );
  },
};
