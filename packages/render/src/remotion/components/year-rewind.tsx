import { rewindSpan, wheelPositions, type ComponentProps } from "@studio/core";
import { Easing, useCurrentFrame } from "remotion";
import { chooseFont } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { Drawing, knock, Mark, nowMs, Stroke, useInk } from "./ink";
import { Wheels } from "./wheels";

type Props = ComponentProps["year_rewind"];
function layout(_: Props, { stage }: SceneContext) {
  const b = stage.content;
  const gap = 16;
  const w = Math.min((b.w * 0.86 - 3 * gap) / 4, (b.h * 0.56) / 1.42);
  const h = w * 1.42;
  const x = b.x + (b.w - 4 * w - 3 * gap) / 2;
  const strip = Math.min(150, b.h * 0.2);
  // The housing stands 28 clear of the wheels, and the pointer hangs above the strip.
  const below = 74;
  const y = b.y + 28 + (b.h - 28 - h - strip - below) / 2;
  return { texts: {}, x, y, cell: { w, h, gap }, ruler: y + h + below, strip };
}

export const yearRewind: ComponentDef<"year_rewind"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { x, y, cell, ruler, strip } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const { stage } = ctx;
    const { startMs, endMs } = rewindSpan(props, ctx.actions ?? []);
    const yearAt = (f: number) => {
      const t = Math.max(0, Math.min(1, (nowMs(f, ctx) - startMs) / (endMs - startMs)));
      // Winds up slowly, flies, and stops dead on the year.
      return props.from + (props.to - props.from) * Easing.bezier(0.55, 0, 0.25, 1)(t);
    };
    const year = yearAt(frame);
    const hit = knock(frame, ctx, endMs);
    const seen = enter(frame, ctx.fps, ctx.tokens.motion);
    const font = chooseFont("0", "display", 700, ctx.tokens.fonts);
    const small = chooseFont("0", "mono", 600, ctx.tokens.fonts);
    const span = Math.abs(props.to - props.from);
    // Enough years on the strip to see it move, few enough to read when it stops.
    const px = Math.max(16, Math.min(60, (stage.width * 1.6) / span));
    const every = px > 40 ? 5 : 10;
    const middle = stage.width / 2;
    const reach = Math.ceil(middle / px) + every;
    const first = Math.ceil((year - reach) / 1);
    const back = props.to < props.from;
    const rush = Math.min(1, Math.abs(year - yearAt(frame - 1)) / 1.5);
    return (
      <Drawing stage={stage} ink={ink} style={{ opacity: Math.min(1, seen * 1.5) }}>
        {/* Streaks show which way time runs. */}
        {rush > 0.05 &&
          Array.from({ length: 14 }, (_, i) => {
            const sy = y - 20 + ((cell.h + 40) * ((i * 37) % 97)) / 97;
            const length = 120 + ((i * 53) % 200);
            const travel = ((frame * (46 + (i % 5) * 14) + i * 311) % (stage.width + 500)) - 250;
            const sx = back ? stage.width - travel : travel;
            return (
              <Stroke
                key={i}
                ink={ink}
                d={`M${sx} ${sy}h${back ? length : -length}`}
                color={c.accent}
                width={3}
                lit={0.4}
                opacity={rush * 0.55}
              />
            );
          })}
        <g
          transform={`translate(${middle} ${y + cell.h / 2}) scale(${1 + hit * 0.05}) translate(${-middle} ${-(y + cell.h / 2)})`}
        >
          <rect
            x={x - 28}
            y={y - 28}
            width={4 * cell.w + 3 * cell.gap + 56}
            height={cell.h + 56}
            rx={ctx.tokens.radius}
            fill={ink.tone("muted", 2)}
            stroke={c.text}
            strokeWidth={4}
          />
          <Wheels
            ink={ink}
            font={font}
            positions={wheelPositions(year, 4)}
            before={wheelPositions(yearAt(frame - 1), 4)}
            x={x}
            y={y}
            cell={cell}
          />
        </g>
        <path d={`M0 ${ruler}H${stage.width}`} stroke={c.text} strokeWidth={3} />
        {Array.from({ length: reach * 2 }, (_, i) => first + i).map((n) => {
          const tx = middle + (n - year) * px;
          const major = n % every === 0;
          return (
            <g key={n}>
              <path
                d={`M${tx} ${ruler}v${major ? strip * 0.34 : strip * 0.16}`}
                stroke={major ? c.text : c.muted}
                strokeWidth={major ? 3.5 : 2}
              />
              {major && (
                <Mark
                  x={tx}
                  y={ruler + strip * 0.62}
                  size={Math.min(34, px * every * 0.36)}
                  font={small}
                  color={n === props.to ? c.accent : c.muted}
                >
                  {String(n)}
                </Mark>
              )}
            </g>
          );
        })}
        <path
          d={`M${middle} ${ruler + 6}l-18 -30h36Z`}
          fill={c.accent}
          stroke={c.background}
          strokeWidth={3}
        />
      </Drawing>
    );
  },
};
