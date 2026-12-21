import { AbsoluteFill, Img, random, staticFile, useCurrentFrame } from "remotion";
import type { ReactNode } from "react";
import type { Texture } from "@studio/core";

/** Grounds with a grain image. Flat and glowing grounds have no stock to show. */
const GRAIN: Partial<Record<Texture["ground"], string>> = {
  paper: "textures/paper.png",
  photo: "textures/photo.png",
  crt: "textures/crt.png",
  glass: "textures/glass.png",
};

// No state between frames. https://www.remotion.dev/docs/flickering
/** Overlay the chapter stock before captions, in absolute frame coordinates. */
export function TextureLayer({
  texture: t,
  frame,
  seed = 0,
}: {
  texture: Texture;
  frame: number;
  seed?: number;
}) {
  const r = (i: number) => random(seed + "/" + frame + "/" + i);
  const ink = t.tint ?? "#000000";
  const grain = GRAIN[t.ground];
  // Only paper darkens toward its own stain. Frost flecks are white, whatever the tint.
  const edge = t.ground === "paper" || t.ground === "glass" ? ink : "#000000";
  const fleck = t.ground === "glass" ? "#FFFFFF" : ink;
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      {t.grain > 0 && grain && (
        <Img
          src={staticFile(grain)}
          style={{
            position: "absolute",
            width: 2048,
            height: 2048,
            left: -Math.floor(128 * r(-1)),
            top: -Math.floor(128 * r(-2)),
            opacity: t.grain,
          }}
        />
      )}
      <svg width="100%" height="100%" viewBox="0 0 1920 1080" preserveAspectRatio="none">
        {Array.from({ length: Math.round(60 * t.dust) }, (_, i) => (
          <path
            key={i}
            d={`M${1920 * r(3 * i)} ${1080 * r(3 * i + 1)}l2 1`}
            stroke={fleck}
            strokeLinecap="round"
            opacity={0.45 * r(3 * i + 2)}
            strokeWidth={3}
          />
        ))}
        {r(200) < t.scratches && (
          <path d={`M${r(202) * 1920} 0l${r(203) * 16} 1080`} stroke={ink} opacity={0.23} />
        )}
      </svg>
      {t.scanlines > 0 && (
        <AbsoluteFill
          style={{
            background: `repeating-linear-gradient(0deg,#00000066 0 2px,transparent 2px 5px),radial-gradient(ellipse at center,${ink}1f,transparent 70%)`,
            opacity: t.scanlines,
          }}
        />
      )}
      {t.vignette > 0 && (
        <AbsoluteFill
          style={{
            background: `radial-gradient(ellipse at center,transparent 48%,${edge} 105%)`,
            opacity: t.vignette,
          }}
        />
      )}
    </AbsoluteFill>
  );
}

/** Move the picture slowly while a scene holds: a camera over a print, or a float on glass. */
export function Drift({
  texture,
  seed = 0,
  frames,
  children,
}: {
  texture: Texture | undefined;
  seed?: number;
  frames: number;
  children: ReactNode;
}) {
  const frame = useCurrentFrame();
  if (!texture || texture.drift === "none") return children;
  const progress = Math.min(1, frame / Math.max(1, frames));
  const style =
    texture.drift === "ken_burns"
      ? {
          transform: `scale(${1 + 0.022 * progress})`,
          transformOrigin: `${40 + 20 * random(seed + "/x")}% ${40 + 20 * random(seed + "/y")}%`,
        }
      : { transform: `translateY(${5 * Math.sin((frame * 2 * Math.PI) / 210)}px)` };
  return <AbsoluteFill style={style}>{children}</AbsoluteFill>;
}
