import { PRESS_LANDS_MS, pencilAt, type ComponentProps } from "@studio/core";
import { random, useCurrentFrame } from "remotion";
import { measure, stack, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { between, lookEasing } from "../motion";
import { TextBlock } from "../ui";
import { gearOutline, gearWindows } from "./gear-shape";
import { boxed, Drawing, knock, pick, useInk } from "./ink";
import { partWords } from "./words";

type Props = ComponentProps["press_clipping"];
function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens, language } = ctx;
  const b = stage.content;
  const portrait = stage.aspect === "9:16";
  const w = portrait ? b.w - 20 : Math.min(b.w * 0.86, b.h * 1.9);
  const sheet = { x: b.x + (b.w - w) / 2, y: b.y + 10, w, h: b.h - 20 };
  const pad = portrait ? 48 : 60;
  const inner = { x: sheet.x + pad, y: sheet.y + 30, w: w - 2 * pad, h: sheet.h - 60 };
  const words = partWords(language);
  const top = Math.round(Math.min(58, inner.h * 0.1));
  const masthead = boxed(words.edition, { ...inner, h: top }, tokens.fonts, {
    role: "serif",
    size: 44,
    minSize: 20,
    weight: 700,
    letterSpacing: 0.12,
    uppercase: true,
    align: "center",
    balance: false,
  });
  const strip = { x: inner.x, y: inner.y + top + 12, w: inner.w, h: 36 };
  const line = { role: "mono", size: 24, minSize: 18, weight: 500 } as const;
  const dateline = boxed(p.dateline, { ...strip, w: inner.w * 0.66 }, tokens.fonts, line);
  const tag = boxed(
    words.illustration,
    { ...strip, x: inner.x + inner.w * 0.68, w: inner.w * 0.32 },
    tokens.fonts,
    { ...line, align: "right" },
  );
  const headTop = strip.y + strip.h + 22;
  const room = inner.y + inner.h - headTop;
  const head = stack(
    [
      {
        key: "headline",
        spec: {
          text: p.headline,
          role: "serif",
          size: portrait ? 104 : 112,
          minSize: 34,
          weight: 800,
          lineHeight: 1.02,
          maxLines: portrait ? 5 : 3,
          keepWords: true,
          align: "center",
        },
        gapAfter: 18,
      },
      ...(p.deck
        ? [
            {
              key: "deck",
              spec: {
                text: p.deck,
                role: "serif" as const,
                size: 40,
                minSize: 22,
                weight: 500,
                lineHeight: 1.22,
                maxLines: 3,
                keepWords: true,
                align: "center" as const,
              },
            },
          ]
        : []),
    ],
    { x: inner.x, y: headTop, w: inner.w, h: room * (p.deck ? 0.68 : 0.6) },
    tokens.fonts,
    "top",
  );
  const bodyTop = headTop + head.height + 30;
  const body = { x: inner.x, y: bodyTop, w: inner.w, h: inner.y + inner.h - bodyTop };
  const texts: Record<string, PlacedText> = { masthead, dateline, tag, ...head.texts };
  return { texts, sheet, inner, strip, body };
}

/** Where the marked words sit, one box for each line they run over. */
function markedBoxes(p: Props, t: PlacedText) {
  const full = t.lines.join(" ");
  const from = full.toLocaleLowerCase().indexOf(p.mark!.toLocaleLowerCase());
  const to = from + p.mark!.length;
  let start = 0;
  return t.lines.flatMap((line, i) => {
    const [a, z] = [Math.max(from, start) - start, Math.min(to, start + line.length) - start];
    start += line.length + 1;
    if (from < 0 || z <= a) return [];
    const width = (s: string) => measure(s, t.font, t.fontSize, t.letterSpacing) / 1.04;
    const x = t.rect.x + (t.rect.w - width(line)) / 2 + width(line.slice(0, a));
    return [{ x, y: t.rect.y + i * t.leading, w: width(line.slice(a, z).trim()), h: t.leading }];
  });
}

export const pressClipping: ComponentDef<"press_clipping"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, sheet, inner, strip, body } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const seed = ctx.seed ?? 0;
    const r = (k: string) => random(`${seed}/press/${k}`);
    const tilt = (pick(ctx, 2) ? 1 : -1) * (0.7 + r("tilt") * 1.1);
    const fall = Math.min(1, (frame * 1000) / ctx.fps / PRESS_LANDS_MS);
    const p = lookEasing(ctx.tokens.motion)(fall);
    const bump = knock(frame, ctx, PRESS_LANDS_MS, 260);
    const draw = pencilAt(ctx.actions ?? []);
    // Torn by hand: many small steps, never a straight cut.
    const edge = (count: number, side: string) =>
      Array.from({ length: count }, (_, i) => ({ s: i / count, o: r(side + i) * 9 }));
    const { x, y, w, h } = sheet;
    const torn = [
      ...edge(46, "t").map(({ s, o }) => `${x + s * w} ${y + o}`),
      ...edge(30, "r").map(({ s, o }) => `${x + w - o} ${y + s * h}`),
      ...edge(46, "b").map(({ s, o }) => `${x + w - s * w} ${y + h - o}`),
      ...edge(30, "l").map(({ s, o }) => `${x + o} ${y + h - s * h}`),
    ].join("L");
    const columns = ctx.stage.aspect === "9:16" ? 2 : 4;
    const gap = 30;
    const colW = (body.w - gap * (columns - 1)) / columns;
    const pictureAt = pick(ctx, columns - 1, 1);
    const picture = {
      x: body.x + pictureAt * (colW + gap),
      y: body.y,
      w: columns === 2 ? colW : colW * 2 + gap,
      h: body.h,
    };
    const showPicture = body.h > 90;
    const m = Math.min(picture.h * 0.38, picture.w * 0.2) / 22;
    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: Math.min(1, fall * 3),
          transformOrigin: `${x + w / 2}px ${y + h / 2}px`,
          transform: `rotate(${tilt + (1 - p) * -28}deg) scale(${1 + (1 - p) * 0.7 - bump * 0.012})`,
        }}
      >
        <Drawing stage={ctx.stage} ink={ink}>
          <path d={`M${torn}Z`} transform="translate(10 16)" fill="#000000" opacity={0.22} />
          <path d={`M${torn}Z`} fill={c.surface} stroke={c.muted} strokeWidth={1.5} />
          <g stroke={c.text} fill="none">
            <path d={`M${inner.x} ${strip.y - 4}h${inner.w}`} strokeWidth={5} />
            <path d={`M${inner.x} ${strip.y + 4}h${inner.w}`} strokeWidth={1.5} />
            <path d={`M${inner.x} ${strip.y + strip.h + 6}h${inner.w}`} strokeWidth={1.5} />
            <path d={`M${inner.x} ${body.y - 12}h${inner.w}`} strokeWidth={1.5} />
          </g>
          {Array.from({ length: columns }, (_, i) => {
            const cx = body.x + i * (colW + gap);
            const hidden =
              showPicture && cx + 1 >= picture.x && cx + colW <= picture.x + picture.w + 1;
            const rows = Math.floor(body.h / 15);
            return (
              !hidden && (
                <g key={i}>
                  {i > 0 && (
                    <path
                      d={`M${cx - gap / 2} ${body.y}v${body.h}`}
                      stroke={c.muted}
                      opacity={0.5}
                    />
                  )}
                  {/* Set too small to read on purpose: the body is rules, never invented copy. */}
                  {Array.from({ length: rows }, (_, k) => {
                    const last = r(`p${i}/${k}`) > 0.86;
                    const indent = k > 0 && r(`p${i}/${k - 1}`) > 0.86 ? 18 : 0;
                    const len = last ? colW * (0.35 + 0.4 * r(`l${i}/${k}`)) : colW - indent;
                    return (
                      <path
                        key={k}
                        d={`M${cx + indent} ${body.y + 8 + k * 15}h${len}`}
                        stroke={c.text}
                        strokeWidth={4.5}
                        strokeDasharray={`${16 + r(`d${i}/${k}`) * 26} 5 ${9 + r(`e${i}/${k}`) * 20} 6`}
                        opacity={0.52}
                      />
                    );
                  })}
                </g>
              )
            );
          })}
          {showPicture && (
            <g>
              <rect
                x={picture.x}
                y={picture.y}
                width={picture.w}
                height={picture.h}
                fill={ink.tone("text", 1)}
                stroke={c.text}
                strokeWidth={3}
              />
              {[
                { gx: 0.4, gy: 0.5, n: 22, a: 0 },
                { gx: 0.4, gy: 0.5, n: 14, a: 0.9 },
              ].map(({ gx, gy, n, a }, i) => {
                const reach = i ? (22 + 14) * m : 0;
                const spin = (frame * 0.35 + r("spin") * 40) * (i ? -22 / 14 : 1);
                return (
                  <g
                    key={i}
                    transform={`translate(${picture.x + picture.w * gx + reach * Math.cos(a - 1.2)} ${picture.y + picture.h * gy + reach * Math.sin(a - 1.2)}) rotate(${spin + (i ? 180 / 14 : 0)})`}
                  >
                    <path
                      d={gearOutline(n, m) + gearWindows(n, m)}
                      fill={c.surface}
                      fillRule="evenodd"
                    />
                    <path
                      d={gearOutline(n, m) + gearWindows(n, m)}
                      fill={ink.tone("text", 3)}
                      fillRule="evenodd"
                      stroke={c.text}
                      strokeWidth={2.4}
                    />
                    <circle r={n * m * 0.14} fill={c.surface} stroke={c.text} strokeWidth={2.4} />
                  </g>
                );
              })}
            </g>
          )}
        </Drawing>
        {Object.entries(texts).map(([key, t]) => (
          <TextBlock
            key={key}
            t={t}
            color={key === "dateline" || key === "tag" ? c.muted : c.text}
          />
        ))}
        {props.mark && (
          <Drawing stage={ctx.stage}>
            {markedBoxes(props, texts.headline!).map((m2, i) => {
              const q = between(
                frame,
                ctx.fps,
                ctx.tokens.motion,
                draw + i * 260,
                draw + 520 + i * 260,
              );
              const [cx, cy, rx, ry] = [
                m2.x + m2.w / 2,
                m2.y + m2.h * 0.52,
                m2.w / 2 + 24,
                m2.h * 0.54,
              ];
              // One loose loop that overshoots where it began, as a pencil does.
              return (
                <path
                  key={i}
                  d={`M${cx - rx * 0.7} ${cy - ry * 0.86}C${cx + rx * 0.4} ${cy - ry * 1.3} ${cx + rx * 1.12} ${cy - ry * 0.7} ${cx + rx} ${cy + ry * 0.1}C${cx + rx * 0.9} ${cy + ry * 1.1} ${cx - rx * 0.5} ${cy + ry * 1.2} ${cx - rx * 0.96} ${cy + ry * 0.45}C${cx - rx * 1.2} ${cy - ry * 0.4} ${cx - rx * 0.6} ${cy - ry * 1.05} ${cx + rx * 0.1} ${cy - ry * 1.08}`}
                  fill="none"
                  stroke={c.accent}
                  strokeWidth={6}
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray="1 1"
                  strokeDashoffset={1 - q}
                  opacity={q > 0 ? 0.9 : 0}
                />
              );
            })}
          </Drawing>
        )}
      </div>
    );
  },
};
