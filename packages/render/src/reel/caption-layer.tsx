import { Fragment, type CSSProperties } from "react";
import type { CaptionGroup, CaptionTrack, TranscriptWord } from "@studio/core";
import { wrap } from "../layout/text";
import { reelFont, reelFontCss, type ReelFontKey } from "./fonts";
import type { PixelRect } from "./footage";

/** Minimum body caption size from skills inventory stage 8 (px). */
export const MIN_BODY_CAPTION_PX = 56;

/** Active caption group state at a cut timestamp. */
export interface ActiveCaption {
  group: CaptionGroup;
  groupIndex: number;
  words: Array<{
    index: number;
    word: TranscriptWord;
    isKey: boolean;
    /** 0 (upcoming) to 1 (fully spoken/lit). */
    lit: number;
  }>;
  /** True when the final group is held past its end to the end of the reel. */
  heldToEnd: boolean;
  /** Whole-group entrance progress in [0, 1]. */
  groupAlpha: number;
}

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/**
 * Finds the active `CaptionGroup` at `cutMs`, or `null` in a gap or in
 * `typography` mode. The final group holds from its `startMs` through the end
 * of the edit so the final frame always shows it completely lit.
 */
export function captionGroupAtMs(
  captions: CaptionTrack,
  cutMs: number,
  cutDurationMs: number,
): { group: CaptionGroup; groupIndex: number; heldToEnd: boolean } | null {
  if (captions.mode === "typography" || captions.groups.length === 0) return null;
  const lastIndex = captions.groups.length - 1;
  for (let i = 0; i < captions.groups.length; i++) {
    const group = captions.groups[i]!;
    if (i === lastIndex) {
      if (cutMs >= group.startMs && cutMs <= cutDurationMs) {
        return { group, groupIndex: i, heldToEnd: cutMs >= group.endMs };
      }
      return null;
    }
    if (cutMs >= group.startMs && cutMs < group.endMs) {
      return { group, groupIndex: i, heldToEnd: false };
    }
  }
  return null;
}

/**
 * Resolves the active caption group and per-word illumination at `cutMs`.
 * Key words come strictly from `group.keyWords`; nothing is inferred here.
 */
export function captionStateAtMs(
  captions: CaptionTrack,
  transcriptWords: readonly TranscriptWord[],
  cutMs: number,
  cutDurationMs: number,
  isFinalFrame = false,
): ActiveCaption | null {
  const hit = captionGroupAtMs(captions, cutMs, cutDurationMs);
  if (!hit) return null;
  const { group, groupIndex, heldToEnd } = hit;
  const keySet = new Set(group.keyWords);
  const lastWord = transcriptWords[group.words.last]!;
  const allLit =
    captions.mode === "phrase" ||
    isFinalFrame ||
    heldToEnd ||
    (groupIndex === captions.groups.length - 1 && cutMs >= lastWord.cutEndMs);

  const groupAlpha =
    isFinalFrame || (groupIndex === 0 && group.startMs <= 40)
      ? 1
      : easeOutCubic(Math.max(0, Math.min(1, (cutMs - group.startMs) / 180)));

  const words: ActiveCaption["words"] = [];
  for (let i = group.words.first; i <= group.words.last; i++) {
    const word = transcriptWords[i]!;
    let lit: number;
    if (allLit) {
      lit = 1;
    } else if (cutMs < word.cutStartMs) {
      lit = 0;
    } else {
      lit = easeOutCubic(Math.max(0, Math.min(1, (cutMs - word.cutStartMs) / 160)));
    }
    words.push({ index: i, word, isKey: keySet.has(i), lit });
  }
  return { group, groupIndex, words, heldToEnd, groupAlpha };
}

/** True when two pixel rectangles overlap by more than a sub-pixel epsilon. */
export function rectsOverlap(a: PixelRect, b: PixelRect): boolean {
  const eps = 0.5;
  return (
    a.x < b.x + b.w - eps &&
    a.x + a.w > b.x + eps &&
    a.y < b.y + b.h - eps &&
    a.y + a.h > b.y + eps
  );
}

/**
 * Keeps a caption box clear of the frame's face box (eyes/mouth plus padding).
 * Tries shifting below the face first, then above it if the lower safe band
 * leaves no room. Returns the adjusted box.
 */
export function avoidFaceBox(
  rect: PixelRect,
  face: PixelRect | null,
  minTop: number,
  maxBottom: number,
  pad = 28,
): PixelRect {
  if (!face) return rect;
  const guarded: PixelRect = {
    x: face.x - pad,
    y: face.y - pad,
    w: face.w + pad * 2,
    h: face.h + pad * 2,
  };
  if (!rectsOverlap(rect, guarded)) return rect;
  const belowY = Math.ceil(guarded.y + guarded.h);
  if (belowY + rect.h <= maxBottom) return { ...rect, y: belowY };
  const aboveY = Math.floor(guarded.y - rect.h);
  if (aboveY >= minTop) return { ...rect, y: aboveY };
  // Last resort: push whichever side gives more vertical clearance.
  const spaceBelow = maxBottom - belowY;
  const spaceAbove = aboveY - minTop;
  return {
    ...rect,
    y:
      spaceBelow >= spaceAbove
        ? Math.max(minTop, Math.min(maxBottom - rect.h, belowY))
        : Math.max(minTop, Math.min(maxBottom - rect.h, aboveY)),
  };
}

/** Measured multi-line caption layout using bundled font advance widths. */
export interface MeasuredCaptionLayout {
  lines: Array<Array<ActiveCaption["words"][number]>>;
  fontSize: number;
  lineHeightPx: number;
  box: PixelRect;
}

/**
 * Wraps the active caption's `roman` words using `layout/text.ts` advance widths,
 * never shrinking body captions below `minSize` (default 56 px), and shifts the
 * resulting box clear of `face`.
 */
export function layoutCaption(
  active: ActiveCaption,
  options: {
    fontKey: ReelFontKey;
    weight: number;
    targetSize: number;
    minSize?: number;
    letterSpacingEm?: number;
    lowercase?: boolean;
    x: number;
    top: number;
    width: number;
    minTop: number;
    maxBottom: number;
    face: PixelRect | null;
  },
): MeasuredCaptionLayout {
  const minSize = Math.max(MIN_BODY_CAPTION_PX, options.minSize ?? MIN_BODY_CAPTION_PX);
  const startSize = Math.max(minSize, options.targetSize);
  const letterSpacing = options.letterSpacingEm ?? -0.035;
  const font = reelFont(options.fontKey, options.weight);
  const display = (s: string) => (options.lowercase ? s.toLocaleLowerCase("en-IN") : s);
  const fullText = active.words.map((w) => display(w.word.roman)).join(" ");

  let chosenSize = minSize;
  let wrapped = wrap(fullText, font, minSize, options.width, letterSpacing);
  for (let size = startSize; size >= minSize; size -= 2) {
    const candidate = wrap(fullText, font, size, options.width, letterSpacing);
    if (candidate.length === 1) {
      chosenSize = size;
      wrapped = candidate;
      break;
    }
    if (size === minSize) {
      chosenSize = minSize;
      wrapped = candidate;
    }
  }

  // Map wrapped line strings back to the original timed word entries in order.
  const lines: Array<Array<ActiveCaption["words"][number]>> = [];
  let cursor = 0;
  for (const line of wrapped) {
    const count = line.split(/\s+/).filter(Boolean).length;
    const slice = active.words.slice(cursor, cursor + count);
    if (slice.length > 0) lines.push(slice);
    cursor += count;
  }
  if (cursor < active.words.length) {
    if (lines.length === 0) lines.push([]);
    lines.at(-1)!.push(...active.words.slice(cursor));
  }

  const lineHeightPx = Math.round(chosenSize * 1.14);
  const rawBox: PixelRect = {
    x: options.x,
    y: options.top,
    w: options.width,
    h: Math.max(lineHeightPx, lines.length * lineHeightPx),
  };
  const box = avoidFaceBox(rawBox, options.face, options.minTop, options.maxBottom);
  return { lines, fontSize: chosenSize, lineHeightPx, box };
}

export interface ReelCaptionLayerProps {
  captions: CaptionTrack;
  transcriptWords: readonly TranscriptWord[];
  cutMs: number;
  cutDurationMs: number;
  isFinalFrame?: boolean;
  /** Default box anchor in pixels. */
  x: number;
  top: number;
  width: number;
  minTop?: number;
  maxBottom?: number;
  face: PixelRect | null;
  /** Visual styling supplied by the look (minimal uses phrase, white, Inter 400, 58 px, lowercase). */
  fontKey?: ReelFontKey;
  weight?: number;
  size?: number;
  minSize?: number;
  letterSpacingEm?: number;
  lowercase?: boolean;
  align?: "left" | "center" | "right";
  color?: string;
  keyColor?: string;
  textShadow?: string;
  style?: CSSProperties;
}

/** Draws the plan's `CaptionTrack` (`phrase` or `word_by_word`); renders nothing in `typography` mode. */
export function ReelCaptionLayer({
  captions,
  transcriptWords,
  cutMs,
  cutDurationMs,
  isFinalFrame = false,
  x,
  top,
  width,
  minTop = 120,
  maxBottom = 1760,
  face,
  fontKey = "sans",
  weight = 400,
  size = 58,
  minSize = MIN_BODY_CAPTION_PX,
  letterSpacingEm = -0.035,
  lowercase = false,
  align = "center",
  color = "#ffffff",
  keyColor = "#f5cf6b",
  textShadow = "0 2px 20px rgba(0,0,0,0.55)",
  style,
}: ReelCaptionLayerProps) {
  const active = captionStateAtMs(captions, transcriptWords, cutMs, cutDurationMs, isFinalFrame);
  if (!active) return null;
  const layout = layoutCaption(active, {
    fontKey,
    weight,
    targetSize: size,
    minSize,
    letterSpacingEm,
    lowercase,
    x,
    top,
    width,
    minTop,
    maxBottom,
    face,
  });
  const wordByWord = captions.mode === "word_by_word";
  return (
    <div
      data-reel-caption-group={active.groupIndex}
      data-reel-caption-mode={captions.mode}
      data-reel-caption-held={active.heldToEnd || isFinalFrame ? "true" : "false"}
      data-reel-caption-box={`${Math.round(layout.box.x)},${Math.round(layout.box.y)},${Math.round(layout.box.w)},${Math.round(layout.box.h)}`}
      data-reel-font-size={layout.fontSize}
      style={{
        position: "absolute",
        left: layout.box.x,
        top: layout.box.y,
        width: layout.box.w,
        textAlign: align,
        ...reelFontCss(fontKey, weight),
        fontSize: layout.fontSize,
        lineHeight: `${layout.lineHeightPx}px`,
        letterSpacing: `${letterSpacingEm}em`,
        color,
        textShadow,
        opacity: active.groupAlpha,
        transform: `translateY(${Math.round((1 - active.groupAlpha) * 10)}px)`,
        ...style,
      }}
    >
      {layout.lines.map((line, lineIdx) => (
        <div key={lineIdx} style={{ whiteSpace: "nowrap" }}>
          {line.map((entry, wordIdx) => {
            const text = lowercase
              ? entry.word.roman.toLocaleLowerCase("en-IN")
              : entry.word.roman;
            const opacity = wordByWord ? 0.25 + 0.75 * entry.lit : 1;
            const rise = wordByWord ? Math.round((1 - entry.lit) * 8) : 0;
            return (
              <Fragment key={entry.index}>
                {wordIdx > 0 ? " " : null}
                <span
                  data-reel-word={entry.index}
                  data-reel-word-lit={entry.lit.toFixed(2)}
                  data-reel-word-key={entry.isKey ? "true" : "false"}
                  style={{
                    display: "inline-block",
                    opacity,
                    transform: rise ? `translateY(${rise}px)` : undefined,
                    color: entry.isKey ? keyColor : undefined,
                    fontWeight: entry.isKey ? Math.max(weight, 600) : undefined,
                  }}
                >
                  {text}
                </span>
              </Fragment>
            );
          })}
        </div>
      ))}
    </div>
  );
}
