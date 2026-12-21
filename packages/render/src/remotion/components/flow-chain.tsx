import { AbsoluteFill, useCurrentFrame } from "remotion";
import {
  Cloud,
  Code,
  Cpu,
  Factory,
  Globe,
  IndianRupee,
  Landmark,
  Receipt,
  ScrollText,
  Shield,
  Smartphone,
  Store,
  Truck,
  User,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { ComponentProps, FlowIcon } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { fitText, place, stack, type PlacedText, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { between, enter, revealTimes, sceneFrame } from "../motion";
import { inkOn, TextBlock } from "../ui";
import { Headline } from "./kit";

type Props = ComponentProps["flow_chain"];

/** Open icons from Lucide (ISC, https://lucide.dev), drawn as strokes in the look's colours. */
const ICONS: Record<FlowIcon, LucideIcon> = {
  policy: ScrollText,
  bank: Landmark,
  factory: Factory,
  store: Store,
  wallet: Wallet,
  rupee: IndianRupee,
  phone: Smartphone,
  chip: Cpu,
  cloud: Cloud,
  code: Code,
  truck: Truck,
  user: User,
  users: Users,
  shield: Shield,
  globe: Globe,
  receipt: Receipt,
};

interface Step {
  /** The tile the icon (or the step number) sits in. */
  tile: Rect;
  /** The whole step, for its card. */
  box: Rect;
}

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const texts: Record<string, PlacedText> = {};
  let top = c.y;
  if (props.title) {
    const band = tokens.look.emphasis === "band";
    const t = fitText(
      {
        text: props.title,
        role: "display",
        weight: 800,
        size: portrait ? 76 : 68,
        minSize: 40,
        maxLines: 2,
        lineHeight: band ? 1.14 : 1.04,
        letterSpacing: -0.015,
        uppercase: tokens.look.uppercaseHeadlines,
      },
      (portrait ? c.w : Math.min(c.w, 1400)) - (band ? 40 : 0),
      tokens.fonts,
    );
    texts.title = place(t, { x: c.x + (band ? 20 : 0), y: top, w: t.width + 1, h: t.height });
    top += t.height + (portrait ? 64 : 56);
  }
  const area: Rect = { x: c.x, y: top, w: c.w, h: c.y + c.h - top };
  const n = props.steps.length;
  const steps: Step[] = [];
  if (portrait) {
    // Steps run down the frame as one column, so every label and detail shrinks
    // together when the chain is long; each step's tile sits beside its text.
    const maxTile = 176;
    const textX = area.x + maxTile * 0.8 + 36;
    const connector = 72;
    const items: StackItem[] = props.steps.flatMap((step, i): StackItem[] => {
      const last = i === n - 1;
      const label: StackItem = {
        key: `label${i}`,
        spec: {
          text: step.label,
          role: "display",
          weight: 800,
          size: 76,
          minSize: 36,
          maxLines: 2,
          lineHeight: 1.05,
        },
        gapAfter: step.detail ? 10 : last ? 0 : connector,
      };
      if (!step.detail) return [label];
      return [
        label,
        {
          key: `detail${i}`,
          spec: {
            text: step.detail,
            role: "body",
            weight: 500,
            size: 46,
            minSize: 28,
            maxLines: 2,
            lineHeight: 1.25,
          },
          gapAfter: last ? 0 : connector,
        },
      ];
    });
    const s = stack(
      items,
      { x: textX, y: area.y, w: area.x + area.w - textX, h: area.h },
      tokens.fonts,
      "center",
    );
    Object.assign(texts, s.texts);
    const blocks = props.steps.map((_, i) => {
      const label = s.texts[`label${i}`]!;
      const end = s.texts[`detail${i}`] ?? label;
      return { y: label.rect.y, h: end.rect.y + end.rect.h - label.rect.y };
    });
    // The tile is as tall as the shortest step allows, leaving room for the connector between tiles.
    const gaps = blocks.slice(1).map((b, i) => b.y - (blocks[i]!.y + blocks[i]!.h));
    const minGap = gaps.length ? Math.min(...gaps) : connector;
    const tile = Math.max(72, Math.min(maxTile * 0.8, ...blocks.map((b) => b.h + minGap - 40)));
    blocks.forEach((b) => {
      steps.push({
        tile: { x: area.x, y: b.y + b.h / 2 - tile / 2, w: tile, h: tile },
        box: { x: area.x, y: b.y, w: area.w, h: b.h },
      });
    });
  } else {
    // Columns left to right, an arrow in the gutter between each pair.
    const gutter = n > 3 ? 72 : 100;
    const colW = (area.w - gutter * (n - 1)) / n;
    const tile = Math.min(200, colW * 0.46);
    props.steps.forEach((step, i) => {
      const x = area.x + i * (colW + gutter);
      const items: StackItem[] = [
        {
          key: `label${i}`,
          spec: {
            text: step.label,
            role: "display",
            weight: 800,
            size: n > 3 ? 62 : 74,
            minSize: 34,
            maxLines: 3,
            lineHeight: 1.05,
          },
          gapAfter: 14,
        },
      ];
      if (step.detail) {
        items.push({
          key: `detail${i}`,
          spec: {
            text: step.detail,
            role: "body",
            weight: 500,
            size: n > 3 ? 40 : 46,
            minSize: 26,
            maxLines: 3,
            lineHeight: 1.25,
          },
        });
      }
      const textTop = area.y + tile + 44;
      const s = stack(
        items,
        { x, y: textTop, w: colW, h: area.y + area.h - textTop },
        tokens.fonts,
        "top",
      );
      Object.assign(texts, s.texts);
      steps.push({
        tile: { x, y: area.y, w: tile, h: tile },
        box: { x, y: area.y, w: colW, h: area.h },
      });
    });
    // Centre the whole chain vertically on the tallest column.
    const bottom = Math.max(
      ...props.steps.map((_, i) => {
        const t = texts[`detail${i}`] ?? texts[`label${i}`]!;
        return t.rect.y + t.rect.h;
      }),
    );
    const dy = Math.max(0, (area.y + area.h - bottom) / 2);
    for (const [k, t] of Object.entries(texts))
      if (k !== "title") texts[k] = { ...t, rect: { ...t.rect, y: t.rect.y + dy } };
    for (const s of steps) s.tile.y += dy;
  }
  props.steps.forEach((step, i) => {
    if (step.icon) return;
    const tile = steps[i]!.tile;
    const num = fitText(
      {
        text: String(i + 1),
        role: "display",
        weight: 800,
        size: Math.round(tile.h * 0.5),
        minSize: 24,
        maxLines: 1,
        lineHeight: 1,
        align: "center",
        tabular: true,
      },
      tile.w,
      tokens.fonts,
    );
    texts[`num${i}`] = place(num, {
      x: tile.x,
      y: tile.y + (tile.h - num.height) / 2,
      w: tile.w,
      h: num.height,
    });
  });
  return { texts, steps, portrait };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, steps, portrait } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion, radius } = tokens;
  const times = revealTimes(
    ctx,
    props.steps.map((s) => `${s.label} ${s.detail ?? ""}`),
  ).map((t, i) => Math.max(t, motion.enterMs * 0.8 + i * motion.staggerMs * 2));
  const last = props.steps.length - 1;
  return (
    <AbsoluteFill>
      {texts.title && (
        <Headline t={texts.title} tokens={tokens} reveal={(i) => enter(frame, fps, motion, i)} />
      )}
      <svg
        width={ctx.stage.width}
        height={ctx.stage.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {steps.slice(0, -1).map((s, i) => {
          const next = steps[i + 1]!;
          // The connector draws from one step to the next, finishing as the next step arrives.
          const draw = between(frame, fps, motion, times[i + 1]! - motion.enterMs, times[i + 1]!);
          const [x1, y1, x2, y2] = portrait
            ? [
                s.tile.x + s.tile.w / 2,
                s.tile.y + s.tile.h + 14,
                next.tile.x + next.tile.w / 2,
                next.tile.y - 14,
              ]
            : [
                s.tile.x + s.tile.w + 22,
                s.tile.y + s.tile.h / 2,
                next.tile.x - 22,
                next.tile.y + next.tile.h / 2,
              ];
          const xe = x1 + (x2 - x1) * draw;
          const ye = y1 + (y2 - y1) * draw;
          const head = 16;
          const angle = Math.atan2(y2 - y1, x2 - x1);
          return (
            <g key={i}>
              <line
                x1={x1}
                y1={y1}
                x2={xe}
                y2={ye}
                stroke={colors.muted}
                strokeWidth={6}
                strokeLinecap="round"
              />
              {draw > 0.98 && (
                <path
                  d={`M ${x2 - head * Math.cos(angle - 0.6)} ${y2 - head * Math.sin(angle - 0.6)} L ${x2} ${y2} L ${x2 - head * Math.cos(angle + 0.6)} ${y2 - head * Math.sin(angle + 0.6)}`}
                  fill="none"
                  stroke={colors.muted}
                  strokeWidth={6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </g>
          );
        })}
      </svg>
      {steps.map((s, i) => {
        const q = enter(frame, fps, motion, 0, times[i]);
        const hero = i === last;
        const fill = hero ? colors.accent : colors.surface;
        const ink = hero ? inkOn(colors.accent) : colors.text;
        const Icon = props.steps[i]!.icon ? ICONS[props.steps[i]!.icon] : null;
        const label = texts[`label${i}`]!;
        const detail = texts[`detail${i}`];
        return (
          <div
            key={i}
            style={{
              opacity: Math.min(1, q * 1.6),
              transform: portrait
                ? `translateX(${(1 - q) * -40}px)`
                : `translateY(${(1 - q) * 40}px)`,
            }}
          >
            <div
              style={{
                position: "absolute",
                left: s.tile.x,
                top: s.tile.y,
                width: s.tile.w,
                height: s.tile.h,
                borderRadius: Math.min(radius * 1.4, s.tile.w / 2),
                background: fill,
                border: hero ? undefined : `3px solid ${colors.text}1f`,
                transform: `scale(${0.8 + 0.2 * q})`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {Icon && (
                <Icon size={s.tile.w * 0.5} color={hero ? ink : colors.accent} strokeWidth={2} />
              )}
            </div>
            {texts[`num${i}`] && (
              <TextBlock t={texts[`num${i}`]!} color={hero ? ink : colors.accent} />
            )}
            <TextBlock t={label} color={hero ? colors.accent : colors.text} />
            {detail && <TextBlock t={detail} color={colors.muted} />}
          </div>
        );
      })}
    </AbsoluteFill>
  );
}

export const flowChain: ComponentDef<"flow_chain"> = { layout, View };
