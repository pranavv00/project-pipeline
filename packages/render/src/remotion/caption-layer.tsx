import { Fragment } from "react";
import { AbsoluteFill } from "remotion";
import type { RenderInput } from "@studio/core";
import { makeStage } from "../layout/safe-area";
import { fitText, measure, stack, type TextSpec } from "../layout/text";
import { pageAt, wordTokens } from "./captions";
import { drawsOwnCaptions, sceneAt } from "./scene";

const PAD_X = 22;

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
  const size = wordByWord ? (portrait ? 68 : 58) : portrait ? 50 : 46;
  const spec: TextSpec = {
    text: at.page.map((t) => t.text).join(" "),
    role: wordByWord ? "display" : "body",
    weight: 800,
    size,
    minSize: 30,
    maxLines: 2,
    lineHeight: 1.2,
    uppercase: captions.uppercase,
    align: "center",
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
  const { block, page, current, wordByWord } = layout;
  const c = input.tokens.colors;
  const mapped = wordTokens(
    block.lines,
    page.map((t) => t.text),
  );
  const radius = Math.min(input.tokens.radius, 18);
  return (
    <AbsoluteFill>
      {block.lines.map((line, i) => {
        const w = measure(line, block.font, block.fontSize, block.letterSpacing);
        const top = block.rect.y + i * block.leading;
        return (
          <div key={i}>
            <div
              style={{
                position: "absolute",
                left: block.rect.x + (block.rect.w - w) / 2 - PAD_X,
                top: top - 2,
                width: w + PAD_X * 2,
                height: block.leading + 4,
                borderRadius: radius,
                background: c.captionBackground,
                opacity: 0.88,
              }}
            />
            <div
              style={{
                position: "absolute",
                left: block.rect.x,
                top,
                width: block.rect.w,
                height: block.leading,
                textAlign: "center",
                whiteSpace: "pre",
                fontFamily: `"${block.font.family}"`,
                fontWeight: block.font.weight,
                fontSize: block.fontSize,
                lineHeight: `${block.leading}px`,
              }}
            >
              {mapped[i]!.map(({ word, token }, j) => {
                const t = page[token]!;
                const isCurrent = wordByWord && token === current;
                const spoken = !wordByWord || token <= current;
                return (
                  <Fragment key={j}>
                    {j > 0 ? " " : null}
                    <span
                      style={{
                        display: "inline-block",
                        color: t.highlight ? c.captionHighlight : c.captionText,
                        opacity: spoken ? 1 : 0.45,
                        textDecoration: isCurrent ? "underline" : undefined,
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
