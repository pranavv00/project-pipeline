import generated from "./manifest.generated.json";

/** Written by scripts/sync-fonts.ts from the bundled font files. */
export interface FontManifest {
  [family: string]: {
    slug: string;
    /** Where the files came from: an npm package or a google/fonts commit and path. */
    source: string;
    version: string;
    licence: string;
    /** Fixed settings for axes other than weight, set with font-variation-settings. */
    axes?: Record<string, number>;
    weights: {
      [weight: string]: {
        files: Array<{ file: string; unicodeRange?: string; format: "woff2" | "truetype" }>;
        /** Advance width in em, keyed by code point. */
        advances: Record<string, number>;
        fallback: number;
        /** The widest digit in em: a counting number sets each digit in a slot this wide. */
        digitWidth: number;
      };
    };
  };
}

export const FONT_MANIFEST = generated as FontManifest;

/** CSS for a family's fixed axes, or undefined when it has none. */
export function variationSettings(family: string): string | undefined {
  const axes = FONT_MANIFEST[family]?.axes;
  if (!axes) return undefined;
  return Object.entries(axes)
    .map(([axis, value]) => `"${axis}" ${value}`)
    .join(", ");
}
