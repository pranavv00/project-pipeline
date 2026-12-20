import { Fragment } from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { fitText, place, type PlacedText } from "../../layout/text";
import { normalizeWord, pageAt, wordTokens } from "../captions";
import type { ComponentDef, SceneContext } from "../component-types";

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
  const w = portrait ? c.w : Math.min(c.w, 1500);
  const fitted = fitText(
    {
      text: at.page.map((t) => t.text).join(" "),
      role: "display",
      weight: 800,
      size: portrait ? 136 : 124,
      minSize: 56,
      maxLines: portrait ? 6 : 3,
      lineHeight: 1.04,
      letterSpacing: -0.015,
      uppercase: tokens.captions.uppercase,
    },
    w,
    tokens.fonts,
  );
  const y = c.y + Math.max(0, (c.h - fitted.height) / 2);
  texts.words = place(fitted, { x: c.x, y, w, h: fitted.height });
  return { texts, page: at };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts, page } = layout(props, ctx, frame);
  const block = texts.words;
  if (!block || !page) return null;
  const { colors } = ctx.tokens;
  const wanted = new Set(props.highlight.map(normalizeWord));
  const ms = (frame / ctx.fps) * 1000;
  const mapped = wordTokens(
    block.lines,
    page.page.map((t) => t.text),
  );
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          left: block.rect.x,
          top: block.rect.y,
          width: block.rect.w,
          fontFamily: `"${block.font.family}"`,
          fontWeight: block.font.weight,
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
              const spoken = interpolate(ms, [t.startMs - 60, t.startMs + 120], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              });
              const hot =
                t.highlight || wanted.has(normalizeWord(word)) || wanted.has(normalizeWord(t.text));
              return (
                <Fragment key={j}>
                  {j > 0 ? " " : null}
                  <span
                    style={{
                      display: "inline-block",
                      color: hot ? colors.accent : colors.text,
                      opacity: 0.18 + 0.82 * spoken,
                      transform: `translateY(${(1 - spoken) * 18}px) scale(${0.96 + 0.04 * spoken})`,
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
