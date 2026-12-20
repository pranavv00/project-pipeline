import { AbsoluteFill, registerRoot, Still } from "remotion";
import type { DesignTokens } from "@studio/core";
import { loadBundledFonts } from "../fonts";
import { loadTokens } from "../../tokens";

void loadBundledFonts();
type Props = { tokens: DesignTokens; text: string; variant: number };

/** A two-line headline over three token-driven treatments, with the channel signature. */
export function Thumbnail({ tokens, text, variant }: Props) {
  const { fonts, colors: c, radius } = tokens;
  const accent = variant === 1 ? c.accentAlt : c.accent;
  const words = text.split(/\s+/);
  const lines = [
    words.slice(0, Math.ceil(words.length / 2)).join(" "),
    words.slice(Math.ceil(words.length / 2)).join(" "),
  ].filter(Boolean);
  const size = Math.min(196, Math.floor(1110 / Math.max(...lines.map((l) => l.length))));
  return (
    <AbsoluteFill
      style={{
        background: variant === 2 ? accent : c.background,
        color: variant === 2 ? c.background : c.text,
        padding: 80,
        justifyContent: "center",
        alignItems: variant === 1 ? "center" : "flex-start",
        fontFamily: fonts.display + ", " + fonts.devanagari,
        fontWeight: 800,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 30,
          border: "4px solid " + (variant === 2 ? c.background : c.surface),
          borderRadius: radius,
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 74,
          fontFamily: fonts.mono,
          fontSize: 34,
          display: "flex",
          alignItems: "center",
          gap: 20,
        }}
      >
        <div
          style={{
            background: variant === 2 ? c.background : accent,
            width: 72,
            height: 22,
            borderRadius: radius,
          }}
        />
        {tokens.handle}
      </div>
      {lines.map((line, i) => (
        <div
          key={i}
          style={{
            fontSize: size,
            lineHeight: 1.15,
            letterSpacing: "-0.035em",
            color: variant !== 2 && i === variant ? accent : undefined,
          }}
        >
          {line}
        </div>
      ))}
    </AbsoluteFill>
  );
}

// Separate entry point so callers can bundle just the still. https://www.remotion.dev/docs/still
registerRoot(() => (
  <Still
    id="Thumbnail"
    width={1280}
    height={720}
    component={Thumbnail}
    defaultProps={{ tokens: loadTokens("demo"), text: "Tech in 24", variant: 0 }}
  />
));
