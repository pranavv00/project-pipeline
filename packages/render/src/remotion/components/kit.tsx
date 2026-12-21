import type { CSSProperties } from "react";
import type { DesignTokens } from "@studio/core";
import { measure, type PlacedText } from "../../layout/text";
import { normalizeWord } from "../captions";
import { inkOn, isNumberish, TextBlock, type Mark } from "../ui";

/**
 * Pieces several components share, so a headline, a kicker or a counting
 * number looks the same wherever it appears in one look.
 */

/** Which words of a headline are set apart: the planner's emphasis, or failing that its numbers. */
export function emphasisTest(emphasis?: string): (word: string) => boolean {
  if (emphasis) {
    const wanted = new Set(emphasis.split(/\s+/).map(normalizeWord).filter(Boolean));
    return (word) => wanted.has(normalizeWord(word));
  }
  return isNumberish;
}

/** The look's mark for emphasised words, drawn to `progress`. */
export function emphasisMark(
  tokens: DesignTokens,
  test: (word: string) => boolean,
  progress: number,
): Mark {
  const c = tokens.colors;
  const mode = tokens.look.emphasis;
  if (mode === "marker")
    return {
      test,
      mode,
      color: c.captionHighlight,
      text: inkOn(c.captionHighlight, c.text, c.background),
      progress,
    };
  if (mode === "band") return { test, mode: "color", color: c.accent, progress };
  if (mode === "underline") return { test, mode, color: c.accent, text: c.text, progress };
  return { test, mode: "color", color: c.accent, progress };
}

/**
 * A display block in the look. In the band look each line sits on its own
 * solid black strip, white text, with emphasis in the accent: the treatment
 * the reference reel's own videos use.
 */
export function Headline({
  t,
  tokens,
  mark,
  style,
  color,
  bandProgress = 1,
  reveal,
}: {
  t: PlacedText;
  tokens: DesignTokens;
  mark?: Mark;
  style?: CSSProperties;
  color?: string;
  bandProgress?: number;
  /** Per-line rise, as TextBlock's reveal. */
  reveal?: (line: number) => number;
}) {
  const c = tokens.colors;
  if (tokens.look.emphasis !== "band")
    return <TextBlock t={t} color={color ?? c.text} mark={mark} style={style} reveal={reveal} />;
  const padX = Math.round(t.fontSize * 0.22);
  const ink = c.captionBackground;
  return (
    <div style={{ position: "absolute", inset: 0, ...style }}>
      {t.lines.map((line, i) => {
        const w = measure(line, t.font, t.fontSize, t.letterSpacing);
        const align = t.spec.align ?? "left";
        const x =
          align === "center"
            ? t.rect.x + (t.rect.w - w) / 2
            : align === "right"
              ? t.rect.x + t.rect.w - w
              : t.rect.x;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x - padX,
              top: t.rect.y + i * t.leading - Math.round(t.leading * 0.04),
              width: (w + padX * 2) * Math.max(0, Math.min(1, reveal ? reveal(i) : bandProgress)),
              height: t.leading + Math.round(t.leading * 0.04),
              background: ink,
            }}
          />
        );
      })}
      <TextBlock t={t} color={inkOn(ink, "#0B0B0C", c.captionText)} mark={mark} reveal={reveal} />
    </div>
  );
}

/** The same block set with the face's own digit widths, for a number once it has landed. */
export const untabular = (t: PlacedText): PlacedText => ({
  ...t,
  spec: { ...t.spec, tabular: false },
});

/** How far into the frame the hero drifts while it holds, as a transform. */
export const driftStyle = (scale: number, originX: number, originY: number): CSSProperties => ({
  transform: `scale(${scale})`,
  transformOrigin: `${originX}px ${originY}px`,
});
