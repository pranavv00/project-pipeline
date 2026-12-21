import { rollSpan, wheelPositions, type ComponentProps } from "@studio/core";
import { Easing, useCurrentFrame } from "remotion";
import { chooseFont } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { boxed, Drawing, Halo, knock, nowMs, pick, useInk } from "./ink";
import { Wheels } from "./wheels";

type Props = ComponentProps["odometer"];

/** The separator standing before each wheel, if any: a comma, a point or nothing. */
function separators(p: Props, wheels: number) {
  return Array.from({ length: wheels }, (_, i) => {
    const left = wheels - p.decimals - i;
    if (p.decimals && left === 0) return ".";
    if (i === 0 || left <= 0 || p.grouping === "none") return "";
    if (left === 3) return ",";
    if (left < 3) return "";
    return (p.grouping === "indian" ? (left - 3) % 2 === 0 : left % 3 === 0) ? "," : "";
  });
}
function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens } = ctx;
  const b = stage.content;
  const portrait = stage.aspect === "9:16";
  const wheels = Math.max(p.decimals + 1, p.value.toFixed(p.decimals).replace(".", "").length);
  const marks = separators(p, wheels);
  const gaps = marks.filter(Boolean).length;
  const pad = portrait ? 34 : 56;
  // A separator takes a quarter of a wheel, and wheels stand an eighteenth apart.
  const units = wheels + gaps * 0.3 + (wheels - 1) * 0.055;
  const w = Math.min((b.w - 2 * pad - 24) / units, (b.h * 0.48) / 1.45, 270);
  const cell = { w, h: w * 1.45, gap: w * 0.055 };
  const total = units * w;
  const box = { w: total + 2 * pad, h: cell.h + 2 * pad };
  const labelH = Math.min(portrait ? 190 : 130, b.h * 0.24);
  const unitH = p.unit || p.prefix ? Math.min(90, b.h * 0.14) : 0;
  const used = labelH + 26 + box.h + (unitH ? unitH + 22 : 0);
  const top = b.y + (b.h - used) / 2;
  const bx = b.x + (b.w - box.w) / 2;
  const by = top + labelH + 26;
  const align = "center" as const;
  const label = boxed(p.label, { x: b.x, y: top, w: b.w, h: labelH }, tokens.fonts, {
    role: "display",
    size: portrait ? 62 : 58,
    minSize: 26,
    maxLines: portrait ? 3 : 2,
    lineHeight: 1.1,
    weight: 700,
    align,
    valign: "bottom",
  });
  const unitText = [p.prefix, p.unit].filter(Boolean).join(" ");
  const texts = {
    label,
    ...(unitH
      ? {
          unit: boxed(unitText, { x: b.x, y: by + box.h + 22, w: b.w, h: unitH }, tokens.fonts, {
            role: "mono",
            size: 48,
            minSize: 24,
            weight: 600,
            align,
          }),
        }
      : {}),
  };
  return {
    texts,
    wheels,
    cell,
    frame: { x: bx, y: by, ...box },
    digits: { x: bx + pad, y: by + pad },
    gaps: marks.map((mark) => ({ mark, width: mark ? w * 0.3 : 0 })),
  };
}

export const odometer: ComponentDef<"odometer"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, wheels, cell, frame: box, digits, gaps } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const { startMs, endMs } = rollSpan(props, ctx.actions ?? []);
    const goal = Math.round(props.value * 10 ** props.decimals);
    const at = (f: number) => {
      const t = Math.max(0, Math.min(1, (nowMs(f, ctx) - startMs) / (endMs - startMs)));
      return wheelPositions(goal * Easing.bezier(0.3, 0, 0.12, 1)(t), wheels);
    };
    const seen = enter(frame, ctx.fps, ctx.tokens.motion);
    const hit = knock(frame, ctx, endMs, 600);
    const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
    const crank = Math.max(0, Math.min(1, (nowMs(frame, ctx) - startMs) / (endMs - startMs)));
    const r = ctx.tokens.radius + 10;
    const side = pick(ctx, 2) ? 1 : -1;
    const hub = { x: cx + side * (box.w / 2 + 44), y: cy };
    const showCrank = box.x - ctx.stage.content.x > 170;
    const turn = crank * 720 - 90;
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink} style={{ opacity: Math.min(1, seen * 1.5) }}>
          {hit > 0 && (
            <Halo ink={ink} x={cx} y={cy} r={box.h * 0.62} color={c.accent} power={hit * 0.6} />
          )}
          {showCrank && (
            <rect
              x={Math.min(cx + (side * box.w) / 2, hub.x)}
              y={cy - 13}
              width={44}
              height={26}
              fill={c.surface}
              stroke={c.text}
              strokeWidth={4}
            />
          )}
          {showCrank && (
            <g transform={`translate(${hub.x} ${hub.y}) rotate(${turn})`}>
              <rect
                x={0}
                y={-11}
                width={104}
                height={22}
                rx={11}
                fill={c.surface}
                stroke={c.text}
                strokeWidth={4}
              />
              <circle cx={94} r={24} fill={c.accent} stroke={c.text} strokeWidth={4} />
            </g>
          )}
          <rect {...boxOf(box)} rx={r} fill={c.background} />
          <rect
            {...boxOf(box)}
            rx={r}
            fill={ink.tone("muted", 2)}
            stroke={c.text}
            strokeWidth={5}
          />
          <rect
            x={box.x + 11}
            y={box.y + 11}
            width={box.w - 22}
            height={box.h - 22}
            rx={Math.max(0, r - 8)}
            fill="none"
            stroke={c.accent}
            strokeWidth={2.5}
          />
          {[
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ].map(([i, j]) => (
            <g
              key={`${i}${j}`}
              transform={`translate(${box.x + 24 + i! * (box.w - 48)} ${box.y + 24 + j! * (box.h - 48)}) rotate(${i! * 70 + j! * 40 + 20})`}
            >
              <circle r={7} fill={c.surface} stroke={c.text} strokeWidth={2} />
              <path d="M-5 0H5" stroke={c.text} strokeWidth={2} />
            </g>
          ))}
          <Wheels
            ink={ink}
            font={chooseFont("0", "display", 700, ctx.tokens.fonts)}
            positions={at(frame)}
            before={at(frame - 1)}
            x={digits.x}
            y={digits.y}
            cell={cell}
            gaps={gaps}
            shake={hit * 3}
          />
        </Drawing>
        <TextBlock t={texts.label} color={c.text} style={riseStyle(seen)} />
        {texts.unit && (
          <TextBlock
            t={texts.unit}
            color={c.accent}
            style={riseStyle(enter(frame, ctx.fps, ctx.tokens.motion, 2))}
          />
        )}
      </>
    );
  },
};
const boxOf = (b: { x: number; y: number; w: number; h: number }) => ({
  x: b.x,
  y: b.y,
  width: b.w,
  height: b.h,
});
