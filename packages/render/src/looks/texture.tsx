import { AbsoluteFill, Img, random, staticFile } from "remotion";
import type { Texture } from "@studio/core";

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
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      {t.grain > 0 && (
        <Img
          src={staticFile("textures/" + t.ground + ".png")}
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
            stroke={ink}
            strokeLinecap="round"
            opacity={0.45 * r(3 * i + 2)}
            strokeWidth={3}
          />
        ))}
        {r(200) < t.scratches && (
          <path d={`M${r(202) * 1920} 0l${r(203) * 16} 1080`} stroke={ink} opacity={0.23} />
        )}
      </svg>
      {t.vignette > 0 && (
        <AbsoluteFill
          style={{
            background: `radial-gradient(ellipse at center,transparent 48%,${ink} 105%)`,
            opacity: t.vignette,
          }}
        />
      )}
    </AbsoluteFill>
  );
}
