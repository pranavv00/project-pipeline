import { useMemo } from "react";
import type { ComponentProps } from "@studio/core";
import { Easing, useCurrentFrame } from "remotion";
import { fitText, place, type PlacedText, type TextSpec } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { TextBlock } from "../ui";
import { Drawing, useInk } from "./ink";

type Props = ComponentProps["credits_roll"];
type Kind = "title" | "heading" | "name" | "detail" | "closing";

/** The whole roll as one tall column, from its own top. Every line fits the column's width. */
function column(p: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const w = Math.min(stage.content.w, 1240);
  const x = stage.content.x + (stage.content.w - w) / 2;
  const base = { lineHeight: 1.18, align: "center" as const, keepWords: true };
  const specs: Record<Kind, Omit<TextSpec, "text">> = {
    title: {
      ...base,
      role: "display",
      size: portrait ? 84 : 92,
      minSize: 40,
      weight: 800,
      maxLines: 3,
    },
    heading: {
      ...base,
      role: "mono",
      size: 36,
      minSize: 22,
      weight: 600,
      maxLines: 2,
      letterSpacing: 0.16,
      uppercase: true,
      balance: true,
    },
    name: {
      ...base,
      role: "serif",
      size: portrait ? 46 : 56,
      minSize: 24,
      weight: 600,
      maxLines: 4,
    },
    detail: { ...base, role: "body", size: 34, minSize: 20, weight: 500, maxLines: 3 },
    closing: {
      ...base,
      role: "display",
      size: portrait ? 74 : 84,
      minSize: 34,
      weight: 700,
      maxLines: 4,
    },
  };
  const rows: { kind: Kind; t: PlacedText }[] = [];
  let y = 0;
  const add = (kind: Kind, text: string, after: number) => {
    const fit = fitText({ ...specs[kind], text }, w, tokens.fonts);
    rows.push({ kind, t: place(fit, { x, y, w, h: fit.height }) });
    y += fit.height + after;
  };
  add("title", p.title, 110);
  for (const s of p.sections) {
    add("heading", s.heading, 44);
    s.rows.forEach((r, i) => {
      const last = i === s.rows.length - 1;
      add("name", r.name, r.detail ? 6 : last ? 110 : 40);
      if (r.detail) add("detail", r.detail, last ? 110 : 40);
    });
  }
  y += 60;
  add("closing", p.closing, 0);
  return rows;
}

function offsetAt(rows: ReturnType<typeof column>, ctx: SceneContext, frame: number) {
  const b = ctx.stage.content;
  const middle = b.y + b.h / 2;
  const centre = (t: PlacedText) => t.rect.y + t.rect.h / 2;
  // The title opens in the middle, holds a moment, and the closing line comes to rest there.
  const total = centre(rows.at(-1)!.t) - centre(rows[0]!.t);
  const hold = Math.min(0.9 * ctx.fps, ctx.durationInFrames * 0.12);
  const rest = Math.min(1.8 * ctx.fps, ctx.durationInFrames * 0.18);
  const t = Math.max(
    0,
    Math.min(1, (frame - hold) / Math.max(1, ctx.durationInFrames - hold - rest)),
  );
  const eased = Easing.bezier(0.12, 0.04, 0.88, 0.96)(t);
  return middle - centre(rows[0]!.t) - total * eased;
}

/** A row's strength as it nears the edge of the window: whole inside, gone at the edge. */
function edgeFade(t: PlacedText, top: number, bottom: number) {
  const room = Math.min(t.rect.y - top, bottom - (t.rect.y + t.rect.h));
  return Math.max(0, Math.min(1, room / 70));
}
function rowsAt(all: ReturnType<typeof column>, ctx: SceneContext, frame: number) {
  const b = ctx.stage.content;
  const dy = offsetAt(all, ctx, frame);
  return all.flatMap((row, i) => {
    const t = { ...row.t, rect: { ...row.t.rect, y: row.t.rect.y + dy } };
    const opacity = edgeFade(t, b.y, b.y + b.h);
    return opacity > 0 ? [{ i, kind: row.kind, t, opacity }] : [];
  });
}

export const creditsRoll: ComponentDef<"credits_roll"> = {
  layout: (p, ctx, frame) => ({
    texts: Object.fromEntries(rowsAt(column(p, ctx), ctx, frame).map((r) => [`row${r.i}`, r.t])),
  }),
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const all = useMemo(() => column(props, ctx), [props, ctx]);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          {rowsAt(all, ctx, frame).map(({ i, kind, t, opacity }) => {
            if (kind !== "heading") return null;
            const y = t.rect.y + t.rect.h / 2;
            const cx = t.rect.x + t.rect.w / 2;
            const from = t.width / 2 + 34;
            const reach = Math.min(190, t.rect.w / 2 - from);
            return (
              reach > 20 && (
                <g key={i} opacity={opacity} stroke={c.accent} fill={c.accent} strokeWidth={2.5}>
                  {[-1, 1].map((s) => (
                    <g key={s}>
                      <path d={`M${cx + s * from} ${y}h${s * reach}`} />
                      <path d={`M${cx + s * from} ${y - 7}l7 7 -7 7 -7 -7Z`} stroke="none" />
                    </g>
                  ))}
                </g>
              )
            );
          })}
        </Drawing>
        {rowsAt(all, ctx, frame).map(({ i, kind, t, opacity }) => (
          <TextBlock
            key={i}
            t={t}
            color={kind === "heading" ? c.accent : kind === "detail" ? c.muted : c.text}
            style={{ opacity }}
          />
        ))}
      </>
    );
  },
};
