import { Fragment, type CSSProperties } from "react";
import { AbsoluteFill, Easing, interpolate } from "remotion";
import type { RenderInput } from "@studio/core";
import { makeStage } from "../layout/safe-area";
import { fitText, measure, stack, type TextSpec } from "../layout/text";
import { pageAt, wordTokens } from "./captions";
import { drawsOwnCaptions, sceneAt } from "./scene";
import { fontCss } from "./ui";

const PAD_X = 24;

/** Tokens per block in phrase_block: the line as a block, paged when it is long. */
export const phrasePageSize = (maxWordsPerLine: number) => Math.max(6, maxWordsPerLine * 2 + 2);

/** Pure: what the caption layer shows at `ms`, laid out in the caption band. Null when nothing is spoken. */
export function captionLayout(input: RenderInput, ms: number) {
  const scene = sceneAt(input, ms);
  if (!scene || drawsOwnCaptions(scene.component)) return null;
  const { captions } = input.tokens;
  const wordByWord = input.captionStyle === "word_by_word";
  const at = pageAt(
    input.lines,
    wordByWord ? captions.maxWordsPerLine : phrasePageSize(captions.maxWordsPerLine),
    ms,
  );
  if (!at) return null;
  const portrait = input.aspect === "9:16";
  const band = makeStage(input.aspect, captions, { withCaptions: true }).caption;
  const width = band.w - PAD_X * 2;
  const size = wordByWord ? (portrait ? 74 : 60) : portrait ? 54 : 46;
  const spec: TextSpec = {
    text: at.page.map((t) => t.text).join(" "),
    role: wordByWord ? "display" : "body",
    weight: wordByWord ? 800 : 700,
    size,
    minSize: wordByWord ? (portrait ? 44 : 36) : portrait ? 34 : 30,
    maxLines: 2,
    lineHeight: 1.18,
    uppercase: captions.uppercase,
    align: "center",
    balance: true,
  };
  const oneLine = { ...spec, maxLines: 1, minSize: Math.round(size * 0.85) };
  const { texts } = stack(
    [
      {
        key: "caption",
        spec: fitText(oneLine, width, input.tokens.fonts).overflow ? spec : oneLine,
        width,
      },
    ],
    band,
    input.tokens.fonts,
    captions.position === "bottom" ? "bottom" : "center",
  );
  const block = texts.caption!;
  return { block, page: at.page, current: at.current, band, wordByWord };
}

export function CaptionLayer({ input, ms }: { input: RenderInput; ms: number }) {
  const layout = captionLayout(input, ms);
  if (!layout) return null;
  const { block, page, current, band, wordByWord } = layout;
  const c = input.tokens.colors;
  const { treatment, activeWord } = input.tokens.captions;
  const mapped = wordTokens(
    block.lines,
    page.map((t) => t.text),
  );
  const radius = Math.min(input.tokens.radius, 18);
  // A new page settles in over 140 ms; a page never animates out, it is replaced.
  const arrive = interpolate(ms - page[0]!.startMs, [-40, 140], [0, 1], {
    easing: Easing.out((t) => Easing.cubic(t)),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const textEffect: CSSProperties =
    treatment === "outline"
      ? {
          WebkitTextStroke: `${Math.round(block.fontSize * 0.14)}px ${c.captionBackground}`,
          paintOrder: "stroke fill",
          textShadow: `0 ${Math.round(block.fontSize * 0.08)}px ${Math.round(block.fontSize * 0.2)}px ${c.captionBackground}cc`,
        }
      : treatment === "plain"
        ? { textShadow: `0 2px 18px ${c.captionBackground}` }
        : {};
  return (
    <AbsoluteFill
      style={{
        opacity: arrive,
        transform: `translateY(${(1 - arrive) * 10}px) scale(${0.97 + 0.03 * arrive})`,
        transformOrigin: `${band.x + band.w / 2}px ${block.rect.y + block.rect.h / 2}px`,
      }}
    >
      {treatment === "band" && (
        <div
          style={{
            position: "absolute",
            left: band.x - 8,
            top: block.rect.y - 14,
            width: band.w + 16,
            height: block.rect.h + 28,
            background: c.captionBackground,
            borderRadius: Math.min(radius, 6),
          }}
        />
      )}
      {block.lines.map((line, i) => {
        const w = measure(line, block.font, block.fontSize, block.letterSpacing);
        const top = block.rect.y + i * block.leading;
        return (
          <div key={i}>
            {treatment === "pill" && (
              <div
                style={{
                  position: "absolute",
                  left: block.rect.x + (block.rect.w - w) / 2 - PAD_X,
                  top: top - 4,
                  width: w + PAD_X * 2,
                  height: block.leading + 8,
                  borderRadius: radius,
                  background: c.captionBackground,
                  opacity: 0.9,
                }}
              />
            )}
            <div
              style={{
                position: "absolute",
                left: block.rect.x,
                top,
                width: block.rect.w,
                height: block.leading,
                textAlign: "center",
                whiteSpace: "pre",
                ...fontCss(block.font),
                fontSize: block.fontSize,
                lineHeight: `${block.leading}px`,
                letterSpacing: block.letterSpacing ? `${block.letterSpacing}em` : undefined,
              }}
            >
              {mapped[i]!.map(({ word, token }, j) => {
                const t = page[token]!;
                const isCurrent = wordByWord && token === current;
                const spoken = !wordByWord || token <= current;
                const boxed = isCurrent && activeWord === "box";
                const color = boxed
                  ? c.captionBackground
                  : t.highlight || (isCurrent && activeWord === "color")
                    ? c.captionHighlight
                    : c.captionText;
                return (
                  <Fragment key={j}>
                    {j > 0 ? " " : null}
                    <span
                      style={{
                        display: "inline-block",
                        position: "relative",
                        color,
                        opacity: spoken ? 1 : treatment === "outline" ? 0.35 : 0.5,
                        ...(boxed
                          ? {
                              background: c.captionHighlight,
                              borderRadius: Math.min(radius, 10),
                              padding: `0 ${Math.round(block.fontSize * 0.12)}px`,
                              margin: `0 -${Math.round(block.fontSize * 0.12)}px`,
                            }
                          : textEffect),
                        textDecoration:
                          isCurrent && activeWord === "underline" ? "underline" : undefined,
                        textDecorationColor: c.captionHighlight,
                        textDecorationThickness: Math.round(block.fontSize * 0.09),
                        textUnderlineOffset: Math.round(block.fontSize * 0.14),
                      }}
                    >
                      {word}
                    </span>
                  </Fragment>
                );
              })}
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
}
