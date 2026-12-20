import { loadFont } from "@remotion/fonts";
import { staticFile } from "remotion";
import { FONT_MANIFEST } from "../fonts/manifest";

/**
 * Registers every bundled face from `public/fonts`. loadFont blocks rendering
 * until the font is ready and fails the render if a file is missing:
 * https://www.remotion.dev/docs/fonts-api/load-font
 */
export function loadBundledFonts(): Promise<unknown> {
  const loads: Array<Promise<unknown>> = [];
  for (const [family, entry] of Object.entries(FONT_MANIFEST)) {
    for (const [weight, { files }] of Object.entries(entry.weights)) {
      for (const { file, unicodeRange } of files) {
        loads.push(
          loadFont({ family, url: staticFile(file), weight, format: "woff2", unicodeRange }),
        );
      }
    }
  }
  return Promise.all(loads);
}
