import { OffthreadVideo, staticFile } from "remotion";
import type { AspectRatio, EditPlan } from "@studio/core";
import { cameraAtMs, framingAtFrame, frameToCutMs, videoCropStyle } from "./footage";

export interface FootageLayerProps {
  plan: EditPlan;
  aspect: AspectRatio;
  /** Asset path relative to the bundle's `public/` directory (passed to `staticFile`). Empty string renders a neutral placeholder for Studio preview defaults. */
  cutSrc: string;
  frame: number;
  fps: number;
  width: number;
  height: number;
  /** Transform origin for camera moves in pixels (defaults to upper-centre where the speaker's head sits). */
  originX?: number;
  originY?: number;
  /** Override camera moves only when a secondary view (e.g. minimal polaroid) intentionally stays un-punched. */
  applyCamera?: boolean;
}

/**
 * Plays the local cut file (muted: voice is mixed afterwards by the sound mixer)
 * with frame-accurate seeking via `<OffthreadVideo>` and `staticFile()`:
 * - https://www.remotion.dev/docs/offthreadvideo
 * - https://www.remotion.dev/docs/staticfile
 *
 * `@remotion/media`'s `<Video>` is not installed in `@studio/render`, so we use
 * `remotion`'s `<OffthreadVideo>`, which extracts exact frames via FFmpeg/Rust
 * during renders with no browser `<video>` seek drift and no external network
 * fetch (the cut file is placed in the temporary bundle's `public/` directory).
 *
 * Camera moves always wrap the video in a separate `<div>`; the video element
 * only carries its framing crop size/offset. No CSS filter is applied to the
 * footage itself: `minimal` applies its warm dark grade via an overlay scrim
 * (see `minimal.tsx`) to avoid Chromium filter quirks and keep the kit's rule.
 */
export function FootageLayer({
  plan,
  aspect,
  cutSrc,
  frame,
  fps,
  width,
  height,
  originX = width * 0.5,
  originY = height * 0.43,
  applyCamera = true,
}: FootageLayerProps) {
  const { key, track } = framingAtFrame(plan, aspect, frame, fps);
  const camera = applyCamera
    ? cameraAtMs(plan.camera, frameToCutMs(frame, fps, plan.cut.cutDurationMs))
    : { scale: 1 };
  // Cover the viewport with the framed picture at one uniform source scale.
  // Face coordinates are relative to that picture, not the decoded video.
  const { crop: box, face } = key;
  const framedWidth = (box.right - box.left) * track.sourceWidth;
  const framedHeight = (box.bottom - box.top) * track.sourceHeight;
  const scale = Math.max(width / framedWidth, height / framedHeight);
  const w = framedWidth * scale;
  const h = framedHeight * scale;
  const focusX = face ? (face.left + face.right) / 2 : 0.5;
  const focusY = face ? (face.top + face.bottom) / 2 : 0.43;
  const crop = {
    ...videoCropStyle(key, w, h),
    left:
      -box.left * track.sourceWidth * scale -
      Math.max(0, Math.min(w - width, w * focusX - width / 2)),
    top:
      -box.top * track.sourceHeight * scale -
      Math.max(0, Math.min(h - height, h * focusY - height * 0.43)),
  };
  return (
    <div
      data-reel-footage-wrapper
      data-framing-key={key.sourceMs}
      data-camera-scale={camera.scale.toFixed(4)}
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width,
        height,
        overflow: "hidden",
        backgroundColor: "#14100c",
      }}
    >
      <div
        data-reel-camera-wrapper
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width,
          height,
          transform: `scale(${camera.scale})`,
          transformOrigin: `${originX}px ${originY}px`,
        }}
      >
        {cutSrc ? (
          <OffthreadVideo src={staticFile(cutSrc)} muted style={crop} />
        ) : (
          <div
            data-reel-footage-placeholder
            style={{
              ...crop,
              background: "linear-gradient(160deg, #3c3024 0%, #1d1610 100%)",
            }}
          />
        )}
      </div>
    </div>
  );
}
