import type { ReactNode } from "react";
import type { FontChoice } from "../../layout/text";
import { Mark, type Ink } from "./ink";

/** Number wheels behind a slot, each at its own turn. Fast wheels smear, as they would on film. */
export function Wheels({
  ink,
  font,
  positions,
  before,
  x,
  y,
  cell,
  gaps = [],
  shake = 0,
}: {
  ink: Ink;
  font: FontChoice;
  /** Where each wheel stands now, and where it stood a frame ago. */
  positions: readonly number[];
  before: readonly number[];
  x: number;
  y: number;
  cell: { w: number; h: number; gap: number };
  /** Extra room before a wheel, for a separator drawn there. */
  gaps?: readonly { width: number; mark: string }[];
  shake?: number;
}): ReactNode {
  const { c } = ink;
  const size = cell.h * 0.74;
  let left = x;
  return positions.map((p, i) => {
    const gap = gaps[i];
    left += gap?.width ?? 0;
    const cx = left;
    left += cell.w + cell.gap;
    // The shorter way round the wheel, in digits a frame.
    const raw = Math.abs(p - before[i]!);
    const speed = Math.min(raw, 10 - raw);
    const samples = speed < 0.12 ? 1 : speed < 0.6 ? 3 : 5;
    const clip = `${cx + cell.w / 2}`;
    const id = `wheel-${ink.hand}-${Math.round(cx)}-${Math.round(y)}`;
    return (
      <g key={i} transform={`translate(0 ${shake * (i % 2 ? 1 : -1)})`}>
        {gap?.mark && (
          <Mark
            x={cx - gap.width / 2 - cell.gap / 2}
            y={y + cell.h * 0.52}
            size={size * 0.8}
            font={font}
            color={c.muted}
          >
            {gap.mark}
          </Mark>
        )}
        <clipPath id={id}>
          <rect x={cx} y={y} width={cell.w} height={cell.h} rx={cell.w * 0.08} />
        </clipPath>
        <rect
          x={cx}
          y={y}
          width={cell.w}
          height={cell.h}
          rx={cell.w * 0.08}
          fill={c.surface}
          stroke={c.text}
          strokeWidth={ink.hand === "flat" ? 2 : 3}
        />
        <g clipPath={`url(#${id})`}>
          {Array.from({ length: samples }, (_, s) => {
            const at = (((p + (speed * s) / samples) % 10) + 10) % 10;
            const base = Math.floor(at);
            return [-1, 0, 1].map((k) => (
              <Mark
                key={`${s}/${k}`}
                x={Number(clip)}
                y={y + cell.h * (0.5 + (base + k - at) * 0.92)}
                size={size}
                font={font}
                color={c.text}
                opacity={samples === 1 ? 1 : 1.25 / samples}
              >
                {String((base + k + 10) % 10)}
              </Mark>
            ));
          })}
          {/* The wheel curves away at the top and bottom of its slot. */}
          {[0, 1, 2, 3].map((k) => (
            <g key={k} fill={ink.hand === "print" ? ink.tone("text", 1) : c.background}>
              <rect
                x={cx}
                y={y}
                width={cell.w}
                height={cell.h * (0.2 - k * 0.045)}
                opacity={ink.hand === "print" ? 0.4 : 0.26}
              />
              <rect
                x={cx}
                y={y + cell.h * (0.8 + k * 0.045)}
                width={cell.w}
                height={cell.h * (0.2 - k * 0.045)}
                opacity={ink.hand === "print" ? 0.4 : 0.26}
              />
            </g>
          ))}
          <path
            d={`M${cx} ${y + cell.h / 2}h${cell.w * 0.07}M${cx + cell.w * 0.93} ${y + cell.h / 2}h${cell.w * 0.07}`}
            stroke={c.accent}
            strokeWidth={5}
          />
        </g>
      </g>
    );
  });
}
