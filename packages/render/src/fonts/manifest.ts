import generated from "./manifest.generated.json";

/** Written by scripts/sync-fonts.ts from the bundled font files. */
export interface FontManifest {
  [family: string]: {
    slug: string;
    weights: {
      [weight: string]: {
        files: Array<{ file: string; unicodeRange: string }>;
        /** Advance width in em, keyed by code point. */
        advances: Record<string, number>;
        fallback: number;
      };
    };
  };
}

export const FONT_MANIFEST: FontManifest = generated;
