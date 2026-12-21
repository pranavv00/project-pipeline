import { LookPack } from "@studio/core";
export const engraving = LookPack.parse({
  id: "engraving",
  label: "Engraving",
  score: "baroque_pluck",
  illustrationLabel: true,
  transitions: ["fade", "cut"],
  tokens: {
    colors: {
      background: "#EDDBB6",
      surface: "#FFF2D6",
      text: "#302017",
      muted: "#654B32",
      accent: "#8F301A",
      accentAlt: "#24504A",
    },
    fonts: { display: "Newsreader", serif: "Newsreader", mono: "IBM Plex Mono" },
    look: { background: "plain", grain: 0, card: "paper", emphasis: "underline", progress: false },
    motion: { enterMs: 540, staggerMs: 110, transitionMs: 380 },
    radius: 3,
  },
  texture: {
    ground: "paper",
    grain: 0.14,
    dust: 0.45,
    scratches: 0.22,
    vignette: 0.32,
    scanlines: 0,
    tint: "#75451B",
    drift: "none",
  },
});
