/**
 * The fonts bundled in `public/fonts`, all under the SIL Open Font License.
 * Token files may only name families listed here.
 */
export const FAMILIES = [
  { family: "Bricolage Grotesque", slug: "bricolage-grotesque", weights: [800] },
  { family: "Inter", slug: "inter", weights: [400, 700] },
  { family: "IBM Plex Mono", slug: "ibm-plex-mono", weights: [500] },
  { family: "Noto Sans Devanagari", slug: "noto-sans-devanagari", weights: [400, 700, 800] },
  { family: "Anek Devanagari", slug: "anek-devanagari", weights: [400, 700, 800] },
  { family: "Mukta", slug: "mukta", weights: [400, 700] },
  { family: "JetBrains Mono", slug: "jetbrains-mono", weights: [500] },
] as const;

export type FontFamily = (typeof FAMILIES)[number]["family"];

/** Fontsource subsets we copy. Latin-ext carries the rupee sign. */
export const SUBSETS = ["latin", "latin-ext", "devanagari"] as const;
