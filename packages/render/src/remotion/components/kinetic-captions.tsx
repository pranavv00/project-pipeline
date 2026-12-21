import { Fragment } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { fitText, measure, place, type PlacedText } from "../../layout/text";
import { normalizeWord, pageAt, wordTokens } from "../captions";
import type { ComponentDef, SceneContext } from "../component-types";
import { sceneFrame } from "../motion";
import { fontCss, inkOn } from "../ui";

type Props = ComponentProps["kinetic_captions"];

/** Tokens on screen at once. Fewer than the caption layer: these are set much larger. */
const PAGE_SIZE = 5;

function layout(_props: Props, ctx: SceneContext, frame: number) {
  const { stage, tokens } = ctx;
  const portrait = stage.aspect === "9:16";
  const at = pageAt(ctx.lines, PAGE_SIZE, (frame / ctx.fps) * 1000);
  const texts: Record<string, PlacedText> = {};
  if (!at) return { texts, page: null };
  const c = stage.content;
  const band = tokens.look.emphasis === "band";
  const inset = band ? 34 : 0;
  const w = (portrait ? c.w : Math.min(c.w, 1560)) - inset * 2;
  const fitted = fitText(
    {
      text: at.page.map((t) => t.text).join(" "),
      role: "display",
      weight: 800,
      size: portrait ? 140 : 128,
      minSize: 60,
      maxLines: portrait ? 6 : 3,
      lineHeight: band ? 1.16 : 1.02,
      letterSpacing: -0.02,
      uppercase: tokens.captions.uppercase || tokens.look.uppercaseHeadlines,
    },
    w,
    tokens.fonts,
  );
  const anchor = tokens.look.anchor;
  const y =
    anchor === "top"
      ? c.y
      : anchor === "bottom"
        ? c.y + c.h - fitted.height
        : c.y + Math.max(0, (c.h - fitted.height) / 2);
  texts.words = place(fitted, { x: c.x + inset, y, w, h: fitted.height });
  return { texts, page: at };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, page } = layout(props, ctx, frame);
  const block = texts.words;
  if (!block || !page) return null;
  const { colors } = ctx.tokens;
  const band = ctx.tokens.look.emphasis === "band";
  const wanted = new Set(props.highlight.map(normalizeWord));
  const ms = (frame / ctx.fps) * 1000;
  const mapped = wordTokens(
    block.lines,
    page.page.map((t) => t.text),
  );
  const ink = colors.captionBackground;
  return (
    <AbsoluteFill>
      {band &&
        block.lines.map((line, i) => {
          const first = page.page[mapped[i]![0]!.token]!;
          const shown = interpolate(ms, [first.startMs - 80, first.startMs + 120], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.out((t) => Easing.cubic(t)),
          });
          const w = measure(line, block.font, block.fontSize, block.letterSpacing);
          const pad = Math.round(block.fontSize * 0.22);
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: block.rect.x - pad,
                top: block.rect.y + i * block.leading,
                width: (w + pad * 2) * shown,
                height: block.leading,
                background: ink,
              }}
            />
          );
        })}
      <div
        style={{
          position: "absolute",
          left: block.rect.x,
          top: block.rect.y,
          width: block.rect.w,
          ...fontCss(block.font),
          fontSize: block.fontSize,
          lineHeight: `${block.leading}px`,
          letterSpacing: `${block.letterSpacing}em`,
          whiteSpace: "pre",
        }}
      >
        {mapped.map((words, i) => (
          <div key={i} style={{ height: block.leading }}>
            {words.map(({ word, token }, j) => {
              const t = page.page[token]!;
              const spoken = interpolate(ms, [t.startMs - 60, t.startMs + 140], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: Easing.out(Easing.back(1.6)),
              });
              const hot =
                t.highlight || wanted.has(normalizeWord(word)) || wanted.has(normalizeWord(t.text));
              const base = band ? inkOn(ink, "#0B0B0C", colors.captionText) : colors.text;
              return (
                <Fragment key={j}>
                  {j > 0 ? " " : null}
                  <span
                    style={{
                      display: "inline-block",
                      color: hot ? colors.accent : base,
                      opacity: 0.16 + 0.84 * Math.min(1, spoken),
                      transform: `translateY(${(1 - spoken) * 22}px) scale(${0.94 + 0.06 * spoken})`,
                      transformOrigin: "left bottom",
                    }}
                  >
                    {word}
                  </span>
                </Fragment>
              );
            })}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
}

export const kineticCaptions: ComponentDef<"kinetic_captions"> = { layout, View };
