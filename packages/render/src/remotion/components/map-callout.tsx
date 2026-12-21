import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, sceneFrame } from "../motion";
import { Card, riseStyle, TextBlock } from "../ui";
import { pinFor, projection, REGIONS } from "./geo";

type Props = ComponentProps["map_callout"];

const PAD = 36;

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const items: StackItem[] = [
    {
      key: "place",
      spec: {
        text: props.place,
        role: "display",
        weight: 800,
        size: portrait ? 84 : 76,
        minSize: 40,
        maxLines: 2,
        lineHeight: 1.04,
        letterSpacing: -0.015,
        uppercase: tokens.look.uppercaseHeadlines,
      },
      gapAfter: 18,
    },
  ];
  if (props.note) {
    items.push({
      key: "note",
      spec: {
        text: props.note,
        role: "body",
        weight: 500,
        size: portrait ? 44 : 40,
        minSize: 28,
        maxLines: 3,
        lineHeight: 1.3,
      },
    });
  }
  // Portrait: map above, card below. Landscape: map left, card right.
  let card: Rect;
  let mapBox: Rect;
  if (portrait) {
    const inner = { x: c.x + PAD, y: c.y, w: c.w - PAD * 2, h: c.h * 0.34 - PAD * 2 };
    const fitted = stack(items, inner, tokens.fonts, "top");
    card = { x: c.x, y: c.y + c.h - fitted.height - PAD * 2, w: c.w, h: fitted.height + PAD * 2 };
    mapBox = { x: c.x, y: c.y, w: c.w, h: card.y - c.y - 40 };
    const shift = card.y + PAD - inner.y;
    return finish(props, fitted.texts, shift, card, mapBox);
  }
  const cardW = Math.round(c.w * 0.38);
  const inner = { x: c.x + c.w - cardW + PAD, y: c.y + PAD, w: cardW - PAD * 2, h: c.h - PAD * 2 };
  const fitted = stack(items, inner, tokens.fonts, "center");
  const first = Object.values(fitted.texts)[0]!;
  card = { x: c.x + c.w - cardW, y: first.rect.y - PAD, w: cardW, h: fitted.height + PAD * 2 };
  mapBox = { x: c.x, y: c.y, w: c.w - cardW - 48, h: c.h };
  return finish(props, fitted.texts, 0, card, mapBox);
}

function finish(
  props: Props,
  texts: ReturnType<typeof stack>["texts"],
  shift: number,
  card: Rect,
  mapBox: Rect,
) {
  const moved = Object.fromEntries(
    Object.entries(texts).map(([k, t]) => [k, { ...t, rect: { ...t.rect, y: t.rect.y + shift } }]),
  );
  const proj = projection(props.region, mapBox);
  const polys = REGIONS[props.region].polys.map((poly) => poly.map(proj.point));
  const pin = proj.point(pinFor(props.region, props.place));
  return { texts: moved, card, polys, pin, frame: proj.frame };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, card, polys, pin, frame: box } = layout(props, ctx);
  const { tokens } = ctx;
  const { colors, motion } = tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  // The outline draws itself first, then fills, then the pin drops.
  const outline = enter(frame, ctx.fps, motion, 0, 0, motion.enterMs * 2.2);
  const filled = enter(frame, ctx.fps, motion, 2);
  const pulse = (frame % Math.round(ctx.fps * 1.4)) / (ctx.fps * 1.4);
  const drop = p(3);
  const id = `dots-${props.region}`;
  return (
    <AbsoluteFill>
      <svg
        width={ctx.stage.width}
        height={ctx.stage.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        <defs>
          <pattern id={id} width={14} height={14} patternUnits="userSpaceOnUse" x={box.x} y={box.y}>
            <circle cx={7} cy={7} r={3.6} fill={colors.accentAlt} />
          </pattern>
          <clipPath id={`${id}-clip`}>
            <rect x={box.x} y={box.y} width={box.w} height={box.h} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${id}-clip)`}>
          {polys.map((poly, i) => {
            const d =
              poly
                .map((pt, j) => `${j === 0 ? "M" : "L"}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
                .join(" ") + " Z";
            return (
              <g key={i}>
                <path d={d} fill={`${colors.accentAlt}14`} opacity={filled} />
                <path d={d} fill={`url(#${id})`} opacity={0.55 * filled} />
                <path
                  d={d}
                  fill="none"
                  stroke={colors.accentAlt}
                  strokeOpacity={0.7}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  pathLength={1}
                  strokeDasharray="1 1"
                  strokeDashoffset={1 - outline}
                />
              </g>
            );
          })}
        </g>
        <circle
          cx={pin.x}
          cy={pin.y}
          r={20 + 70 * pulse}
          fill="none"
          stroke={colors.accent}
          strokeWidth={4}
          opacity={(1 - pulse) * drop}
        />
        <g transform={`translate(${pin.x} ${pin.y - (1 - drop) * 80})`} opacity={drop}>
          <path
            d="M0 0 C-8 -18 -26 -30 -26 -50 A26 26 0 1 1 26 -50 C26 -30 8 -18 0 0 Z"
            fill={colors.accent}
            stroke={colors.background}
            strokeWidth={4}
          />
          <circle cx={0} cy={-50} r={10} fill={colors.background} />
        </g>
      </svg>
      <div style={riseStyle(p(2), 30)}>
        <Card
          {...card}
          tokens={tokens}
          accentEdge={{ side: "left", color: colors.accent, size: 12 }}
        />
        <TextBlock t={texts.place!} color={colors.text} />
        {texts.note && <TextBlock t={texts.note} color={colors.muted} />}
      </div>
    </AbsoluteFill>
  );
}

export const mapCallout: ComponentDef<"map_callout"> = { layout, View };
