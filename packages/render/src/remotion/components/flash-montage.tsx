import { useLayoutEffect, useRef } from "react";
import { flashTimes, type ComponentProps } from "@studio/core";
import { AbsoluteFill, Easing, random, useCurrentFrame } from "remotion";
import type { ComponentDef, SceneContext } from "../component-types";
import type { PlacedText } from "../../layout/text";
import { TextBlock } from "../ui";
import { boxed, Drawing, nowMs, pick, useInk } from "./ink";

type Props = ComponentProps["flash_montage"];
function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens } = ctx;
  const b = stage.content;
  const portrait = stage.aspect === "9:16";
  const h = portrait ? 150 : 130;
  const w = Math.min(b.w, portrait ? 560 : 620);
  // Two corners take turns, so the year is never lost in the same place twice.
  const corners = [
    { x: b.x, y: b.y + b.h - h, align: "left" as const },
    { x: b.x + b.w - w, y: b.y, align: "right" as const },
    { x: b.x, y: b.y, align: "left" as const },
    { x: b.x + b.w - w, y: b.y + b.h - h, align: "right" as const },
  ];
  const years = p.flashes.map((f, i) => {
    const { align, ...at } = corners[(i + pick(ctx, 4)) % 4]!;
    return boxed(f.year, { ...at, w, h }, tokens.fonts, {
      role: "display",
      size: portrait ? 124 : 116,
      minSize: 40,
      weight: 800,
      lineHeight: 1,
      align,
    });
  });
  const title = p.title
    ? boxed(p.title, b, tokens.fonts, {
        role: "display",
        size: portrait ? 132 : 168,
        minSize: 44,
        weight: 800,
        maxLines: 5,
        lineHeight: 1.04,
        align: "center",
        uppercase: tokens.look.uppercaseHeadlines,
      })
    : undefined;
  return { years, title };
}
/** The one block on screen at a frame: a picture's year, then the title. */
function shownAt(p: Props, ctx: SceneContext, frame: number) {
  const { at, boomMs } = flashTimes(p, ctx.actions ?? []);
  const ms = nowMs(frame, ctx);
  return { at, boomMs, ms, flash: ms >= boomMs ? -1 : at.findLastIndex((t) => t <= ms) };
}

/** Untuned television: coarse grey noise. Its overall brightness never changes, so it does not flash. */
function TvStatic({ frame, seed }: { frame: number; seed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!g) return;
    const image = g.createImageData(240, 135);
    let state = (seed * 7919 + Math.floor(frame / 2) * 104729 + 1) >>> 0;
    for (let i = 0; i < image.data.length; i += 4) {
      // xorshift32: thousands of cells a frame, the same on every machine.
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      const row = Math.floor(i / 960);
      const band = Math.abs(((row + frame * 3) % 135) - 67) < 9 ? 40 : 0;
      const v = 30 + ((state >>> 0) % 130) + band;
      image.data.set([v, v, v + 6, 255], i);
    }
    g.putImageData(image, 0, 0);
  }, [frame, seed]);
  return (
    <canvas
      ref={ref}
      width={240}
      height={135}
      style={{ width: "100%", height: "100%", imageRendering: "pixelated" }}
    />
  );
}

export const flashMontage: ComponentDef<"flash_montage"> = {
  layout(p, ctx, frame) {
    const { years, title } = layout(p, ctx);
    const { ms, boomMs, flash } = shownAt(p, ctx, frame);
    const texts: Record<string, PlacedText> = {};
    if (flash >= 0) texts[`year${flash}`] = years[flash]!;
    if (ms >= boomMs && title) texts.title = title;
    return { texts };
  },
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { years, title } = layout(props, ctx);
    const { at, boomMs, ms, flash } = shownAt(props, ctx, frame);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const { width, height } = ctx.stage;
    if (ms >= boomMs) {
      const t = Math.min(1, (ms - boomMs) / 900);
      const out = Easing.out((x) => Easing.cubic(x))(t);
      return (
        <AbsoluteFill>
          <Drawing stage={ctx.stage} ink={ink}>
            {[0, 1, 2].map((i) => (
              <circle
                key={i}
                cx={width / 2}
                cy={height / 2}
                r={Math.max(0, out - i * 0.13) * width * 0.7}
                fill="none"
                stroke={i === 1 ? ink.alt : c.accent}
                strokeWidth={(1 - t) * (34 - i * 9)}
                opacity={(1 - t) * 0.9}
              />
            ))}
          </Drawing>
          {title && (
            <TextBlock
              t={title}
              color={c.text}
              style={{ opacity: Math.min(1, t * 5), transform: `scale(${1.16 - 0.16 * out})` }}
            />
          )}
        </AbsoluteFill>
      );
    }
    if (flash < 0)
      return (
        <AbsoluteFill>
          <TvStatic frame={frame} seed={ctx.seed ?? 0} />
        </AbsoluteFill>
      );
    const { sceneId, frame: still } = props.flashes[flash]!;
    const year = years[flash]!;
    const since = ms - at[flash]!;
    const pad = 26;
    const text = { w: year.width + 2 * pad, h: year.rect.h + 8 };
    const plateX =
      year.spec.align === "right" ? year.rect.x + year.rect.w - text.w + pad : year.rect.x - pad;
    const push = 1.02 + 0.05 * Math.min(1, since / 900);
    const from = random(`${ctx.seed ?? 0}/f${flash}`);
    return (
      <AbsoluteFill style={{ overflow: "hidden" }}>
        <AbsoluteFill
          style={{
            transform: `scale(${push})`,
            transformOrigin: `${30 + from * 40}% ${35 + from * 30}%`,
          }}
        >
          {ctx.quote?.(sceneId, still)}
        </AbsoluteFill>
        <div
          style={{
            position: "absolute",
            left: Math.max(0, plateX),
            top: year.rect.y - 4,
            width: text.w,
            height: text.h,
            background: c.accent,
          }}
        />
        <TextBlock t={year} color={ink.onAccent} />
      </AbsoluteFill>
    );
  },
};
