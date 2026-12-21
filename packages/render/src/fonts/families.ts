/**
 * The fonts bundled in `public/fonts`, every one under the SIL Open Font
 * License 1.1. Token files may only name families listed here.
 *
 * Two kinds of source:
 * - `fontsource`: WOFF2 subsets copied out of a pinned @fontsource package by
 *   scripts/sync-fonts.ts.
 * - `google-fonts`: the original TTF files, byte for byte, from the
 *   google/fonts repository at a pinned commit, kept in `public/fonts/<slug>`
 *   with the family's OFL.txt saved as LICENSE. Variable files are used as
 *   they are; `axes` pins any axis other than weight (Newsreader's optical
 *   size), and the sync script reads advance widths at those settings.
 */

/** The google/fonts commit every vendored file was taken from (main, 2026-12-18). */
export const GOOGLE_FONTS_COMMIT = "ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9";

interface FontsourceFamily {
  family: string;
  slug: string;
  weights: readonly number[];
  source: { kind: "fontsource"; package: string };
  licence: "OFL-1.1";
}

interface VendoredFamily {
  family: string;
  slug: string;
  weights: readonly number[];
  source: {
    kind: "google-fonts";
    /** Directory in github.com/google/fonts at GOOGLE_FONTS_COMMIT. */
    path: string;
    /** The font's own version string, from its name table. */
    version: string;
    /** File in public/fonts/<slug> per weight; a variable file serves several weights. */
    files: Record<number, { file: string; sha256: string }>;
  };
  /** Fixed settings for axes other than weight, applied in CSS and in measurement. */
  axes?: Record<string, number>;
  licence: "OFL-1.1";
}

export type FamilyEntry = FontsourceFamily | VendoredFamily;

const fontsource = (
  family: string,
  slug: string,
  weights: readonly number[],
): FontsourceFamily => ({
  family,
  slug,
  weights,
  source: { kind: "fontsource", package: `@fontsource/${slug}` },
  licence: "OFL-1.1",
});

const sha = {
  plexDevaRegular: "9a309796ffbe3b6827591eb4e6e7f13e273c38d37b40d12a5ac695172571e88b",
  plexDevaMedium: "a112f36f92ecb6967ee82c643547986462d1ddcff22c20ad024cb0915ddd2bee",
  plexDevaSemiBold: "57f002a2e09846841ebfc59f12d3f3c530d05ff85648d6856dfe44f531c6c84d",
  plexDevaBold: "8c1a55530a59f4d3df71e36ed7090e78511cf1e03c32b932c693ae6ac603b38f",
  khandMedium: "40405d6ac45cec61455b960bc13a353536b9787dff38e8070ad3b9cc18a80639",
  khandSemiBold: "918cb97509c99fe0a9acb857dfa90e5524fc231791fedd76e6bc1f9d94fa038e",
  khandBold: "1e166cadaf044765dc41f99386756376d8b648c71e198133653c142a4e9a086e",
  poppinsRegular: "7e65201e9b79159e2300267cc885e16c8dcef2424cdfa09a29bfb0980a94a7ba",
  poppinsMedium: "90373e7d838d32468438fc3e152dca0bdb12edcab99ea639f158790b1ba1fd05",
  poppinsSemiBold: "d3bf1bdaf0550e83da9ac0b1d1d9fe6db086835a83aa28578e609a394b9a0286",
  poppinsBold: "983676516167748b74de6f4771fb384c664fd913acb8b471122ecacf5da5ea6c",
  poppinsExtraBold: "f2ab17c1a63a0ecc12c2461848fc8a469395e3cd2d641803e889c643d9f958e1",
  teko: "d1321889f262bbbff632e7976349853399cd097b6f382d4b19790c915c13c1ae",
  spaceGrotesk: "acad6de1fc93436f5c0f1f4137751ef04f1aea3063e7036535970ffcfbd79f72",
  newsreader: "8a08d13f8a6c0d51be379a60af84f945f65369a67e509ee3c3bdcc421254d7c1",
  tiro: "d2abcb4d352f0bfab91632df5d9c8173882073c182e662fa731a5a738e6681d7",
};

const same = (file: string, hash: string, weights: number[]) =>
  Object.fromEntries(weights.map((w) => [w, { file, sha256: hash }]));

export const FAMILIES = [
  fontsource("Bricolage Grotesque", "bricolage-grotesque", [800]),
  fontsource("Inter", "inter", [400, 500, 600, 700, 800]),
  fontsource("IBM Plex Mono", "ibm-plex-mono", [400, 500, 600]),
  fontsource("Noto Sans Devanagari", "noto-sans-devanagari", [400, 700, 800]),
  fontsource("Anek Devanagari", "anek-devanagari", [400, 700, 800]),
  fontsource("Mukta", "mukta", [400, 700]),
  fontsource("JetBrains Mono", "jetbrains-mono", [500]),
  {
    family: "IBM Plex Sans Devanagari",
    slug: "ibm-plex-sans-devanagari",
    weights: [400, 500, 600, 700],
    source: {
      kind: "google-fonts",
      path: "ofl/ibmplexsansdevanagari",
      version: "1.1",
      files: {
        400: { file: "IBMPlexSansDevanagari-Regular.ttf", sha256: sha.plexDevaRegular },
        500: { file: "IBMPlexSansDevanagari-Medium.ttf", sha256: sha.plexDevaMedium },
        600: { file: "IBMPlexSansDevanagari-SemiBold.ttf", sha256: sha.plexDevaSemiBold },
        700: { file: "IBMPlexSansDevanagari-Bold.ttf", sha256: sha.plexDevaBold },
      },
    },
    licence: "OFL-1.1",
  },
  {
    family: "Khand",
    slug: "khand",
    weights: [500, 600, 700],
    source: {
      kind: "google-fonts",
      path: "ofl/khand",
      version: "1.102",
      files: {
        500: { file: "Khand-Medium.ttf", sha256: sha.khandMedium },
        600: { file: "Khand-SemiBold.ttf", sha256: sha.khandSemiBold },
        700: { file: "Khand-Bold.ttf", sha256: sha.khandBold },
      },
    },
    licence: "OFL-1.1",
  },
  {
    family: "Poppins",
    slug: "poppins",
    weights: [400, 500, 600, 700, 800],
    source: {
      kind: "google-fonts",
      path: "ofl/poppins",
      version: "4.004",
      files: {
        400: { file: "Poppins-Regular.ttf", sha256: sha.poppinsRegular },
        500: { file: "Poppins-Medium.ttf", sha256: sha.poppinsMedium },
        600: { file: "Poppins-SemiBold.ttf", sha256: sha.poppinsSemiBold },
        700: { file: "Poppins-Bold.ttf", sha256: sha.poppinsBold },
        800: { file: "Poppins-ExtraBold.ttf", sha256: sha.poppinsExtraBold },
      },
    },
    licence: "OFL-1.1",
  },
  {
    family: "Teko",
    slug: "teko",
    weights: [400, 500, 600, 700],
    source: {
      kind: "google-fonts",
      path: "ofl/teko",
      version: "2.000",
      files: same("Teko-VF.ttf", sha.teko, [400, 500, 600, 700]),
    },
    licence: "OFL-1.1",
  },
  {
    family: "Space Grotesk",
    slug: "space-grotesk",
    weights: [400, 500, 700],
    source: {
      kind: "google-fonts",
      path: "ofl/spacegrotesk",
      version: "2.000",
      files: same("SpaceGrotesk-VF.ttf", sha.spaceGrotesk, [400, 500, 700]),
    },
    licence: "OFL-1.1",
  },
  {
    family: "Newsreader",
    slug: "newsreader",
    weights: [400, 500, 600],
    source: {
      kind: "google-fonts",
      path: "ofl/newsreader",
      version: "1.003",
      files: same("Newsreader-VF.ttf", sha.newsreader, [400, 500, 600]),
    },
    // The text cut is too plain and the 72 pt cut too fragile once a phone scales it down.
    axes: { opsz: 36 },
    licence: "OFL-1.1",
  },
  {
    family: "Tiro Devanagari Hindi",
    slug: "tiro-devanagari-hindi",
    weights: [400],
    source: {
      kind: "google-fonts",
      path: "ofl/tirodevanagarihindi",
      version: "1.52",
      files: { 400: { file: "TiroDevanagariHindi-Regular.ttf", sha256: sha.tiro } },
    },
    licence: "OFL-1.1",
  },
] as const satisfies readonly FamilyEntry[];

export type FontFamily = (typeof FAMILIES)[number]["family"];

/** Fontsource subsets we copy. Latin-ext carries the rupee sign. */
export const SUBSETS = ["latin", "latin-ext", "devanagari"] as const;
