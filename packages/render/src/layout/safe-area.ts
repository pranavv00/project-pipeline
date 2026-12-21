import { RENDER_SIZES, type AspectRatio, type DesignTokens } from "@studio/core";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where text may sit, as fractions of the frame. In 9:16 the platform UI of
 * Shorts and Reels covers the top 12 percent, the bottom 22 percent (caption,
 * handle, music strip) and the right 14 percent (like, comment, share); we
 * keep 2 percent more at the bottom because a Reels caption grows when it
 * runs to two lines. The left margin and the 16:9 margins are ours, for
 * breathing room.
 */
export const SAFE_AREA: Record<
  AspectRatio,
  { top: number; bottom: number; left: number; right: number }
> = {
  "9:16": { top: 0.12, bottom: 0.24, left: 0.06, right: 0.14 },
  "16:9": { top: 0.07, bottom: 0.07, left: 0.06, right: 0.06 },
};

/** The caption band's height and its gap to the scene above it. */
const CAPTION_BAND: Record<AspectRatio, { h: number; gap: number }> = {
  "9:16": { h: 210, gap: 40 },
  "16:9": { h: 150, gap: 28 },
};

export interface Stage {
  aspect: AspectRatio;
  width: number;
  height: number;
  /** Everything inside the platform-safe margins. */
  safe: Rect;
  /** Where the scene's own text goes: the safe area minus the caption band. */
  content: Rect;
  /** Where burned-in captions go. Empty when the scene is its own caption. */
  caption: Rect;
}

export function safeRect(aspect: AspectRatio): Rect {
  const { width, height } = RENDER_SIZES[aspect];
  const m = SAFE_AREA[aspect];
  // Rounded inwards, so the rect never reaches a pixel into the platform UI.
  const x = Math.ceil(width * m.left);
  const y = Math.ceil(height * m.top);
  return {
    x,
    y,
    w: Math.floor(width * (1 - m.right)) - x,
    h: Math.floor(height * (1 - m.bottom)) - y,
  };
}

export function makeStage(
  aspect: AspectRatio,
  captions: DesignTokens["captions"],
  options: { withCaptions: boolean },
): Stage {
  const { width, height } = RENDER_SIZES[aspect];
  const safe = safeRect(aspect);
  if (!options.withCaptions) {
    return {
      aspect,
      width,
      height,
      safe,
      content: safe,
      caption: { ...safe, y: safe.y + safe.h, h: 0 },
    };
  }
  const band = CAPTION_BAND[aspect];
  // "middle" lifts the band to the lower third of the safe area; the scene keeps the space above it.
  const bandY =
    captions.position === "bottom"
      ? safe.y + safe.h - band.h
      : Math.round(safe.y + safe.h * 0.66 - band.h / 2);
  return {
    aspect,
    width,
    height,
    safe,
    content: { x: safe.x, y: safe.y, w: safe.w, h: bandY - band.gap - safe.y },
    caption: { x: safe.x, y: bandY, w: safe.w, h: band.h },
  };
}

export function inside(inner: Rect, outer: Rect): boolean {
  const eps = 0.5;
  return (
    inner.x >= outer.x - eps &&
    inner.y >= outer.y - eps &&
    inner.x + inner.w <= outer.x + outer.w + eps &&
    inner.y + inner.h <= outer.y + outer.h + eps
  );
}
