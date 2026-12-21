import type { CSSProperties } from "react";
import {
  cutToSource,
  type AspectRatio,
  type CameraMove,
  type EditPlan,
  type FramingKey,
  type FramingTrack,
  type SourceMs,
} from "@studio/core";

/** One frame's resolved framing lookup against the plan's cut list and framing track. */
export interface ResolvedFraming {
  frame: number;
  cutMs: number;
  sourceMs: SourceMs;
  track: FramingTrack;
  key: FramingKey;
  keyIndex: number;
}

/** Converts an output frame index to cut timeline milliseconds, clamped into `[0, cutDurationMs]`. */
export function frameToCutMs(frame: number, fps: number, cutDurationMs: number): number {
  return Math.min(cutDurationMs, Math.max(0, Math.round((frame * 1000) / fps)));
}

/** Returns the framing track for `aspect`, throwing if the plan lacks one. */
export function framingTrackFor(
  plan: Pick<EditPlan, "framing">,
  aspect: AspectRatio,
): FramingTrack {
  const track = plan.framing.find((f) => f.aspect === aspect);
  if (!track) throw new Error(`edit plan has no framing track for ${aspect}`);
  return track;
}

/**
 * Pure frame-to-crop mapping: converts the output frame to clip time via
 * `cutToSource` and holds the latest framing key at or before that moment.
 */
export function framingAtFrame(
  plan: Pick<EditPlan, "cut" | "framing">,
  aspect: AspectRatio,
  frame: number,
  fps: number,
): ResolvedFraming {
  const cutMs = frameToCutMs(frame, fps, plan.cut.cutDurationMs);
  const sourceMs = cutToSource(plan.cut, cutMs);
  const track = framingTrackFor(plan, aspect);
  let keyIndex = 0;
  for (let i = 0; i < track.keys.length; i++) {
    if (track.keys[i]!.sourceMs <= sourceMs) keyIndex = i;
    else break;
  }
  return { frame, cutMs, sourceMs, track, key: track.keys[keyIndex]!, keyIndex };
}

/** Positions and scales the decoded video inside a `targetW x targetH` viewport so `key.crop` fills it exactly. */
export function videoCropStyle(key: FramingKey, targetW: number, targetH: number): CSSProperties {
  const cropW = key.crop.right - key.crop.left;
  const cropH = key.crop.bottom - key.crop.top;
  const width = targetW / cropW;
  const height = targetH / cropH;
  return {
    position: "absolute",
    left: -key.crop.left * width,
    top: -key.crop.top * height,
    width,
    height,
    maxWidth: "none",
    maxHeight: "none",
  };
}

/** Active camera wrapper transform at `cutMs`, computed strictly from `plan.camera`. */
export interface CameraTransform {
  scale: number;
  activeMoveIds: string[];
}

/** Ease curves matching the skills inventory stage 8 values (power4.out push, power3.out release). */
const power4Out = (t: number) => 1 - (1 - t) ** 4;
const power3Out = (t: number) => 1 - (1 - t) ** 3;

/**
 * Evaluates all `plan.camera` moves at `cutMs`.
 * - `crop_cut`: hard cut to `move.scale`, held for `durationMs`
 * - `drift`: slow linear push from 1 to `move.scale` over `durationMs`
 * - `punch`: quick push-in (`min(140 ms, 28% of duration)`) with power4.out, then release with power3.out
 */
export function cameraAtMs(moves: readonly CameraMove[], cutMs: number): CameraTransform {
  let scale = 1;
  const activeMoveIds: string[] = [];
  for (const move of moves) {
    const end = move.atMs + move.durationMs;
    if (cutMs < move.atMs || cutMs >= end) continue;
    activeMoveIds.push(move.id);
    const elapsed = cutMs - move.atMs;
    const progress = elapsed / move.durationMs;
    if (move.kind === "crop_cut") {
      scale *= move.scale;
    } else if (move.kind === "drift") {
      scale *= 1 + (move.scale - 1) * progress;
    } else {
      const pushMs = Math.min(140, move.durationMs * 0.28);
      if (elapsed <= pushMs) {
        const t = pushMs > 0 ? elapsed / pushMs : 1;
        scale *= 1 + (move.scale - 1) * power4Out(t);
      } else {
        const releaseMs = Math.max(1, move.durationMs - pushMs);
        const t = Math.min(1, (elapsed - pushMs) / releaseMs);
        scale *= 1 + (move.scale - 1) * (1 - power3Out(t));
      }
    }
  }
  return { scale, activeMoveIds };
}

/** Pixel rectangle in a rendered frame. */
export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Projects `key.face` (normalized to the cropped picture) into frame pixels,
 * accounting for the active camera zoom around `(originX, originY)`.
 */
export function faceRectPx(
  key: FramingKey,
  frameW: number,
  frameH: number,
  cameraScale = 1,
  originX = frameW * 0.5,
  originY = frameH * 0.43,
): PixelRect | null {
  if (!key.face) return null;
  const project = (x: number, y: number) => ({
    x: originX + (x - originX) * cameraScale,
    y: originY + (y - originY) * cameraScale,
  });
  const tl = project(key.face.left * frameW, key.face.top * frameH);
  const br = project(key.face.right * frameW, key.face.bottom * frameH);
  const x = Math.max(0, tl.x);
  const y = Math.max(0, tl.y);
  return {
    x,
    y,
    w: Math.max(0, Math.min(frameW, br.x) - x),
    h: Math.max(0, Math.min(frameH, br.y) - y),
  };
}
