import { loadFont } from "@remotion/fonts";
import { staticFile } from "remotion";
import { FONT_MANIFEST } from "../fonts/manifest";

/**
 * Registers every bundled face from `public/fonts`. loadFont blocks rendering
 * until the font is ready and fails the render if a file is missing:
 * https://www.remotion.dev/docs/fonts-api/load-font
 *
 * A variable file is registered once per weight we use. Each face declares a
 * single weight, so the browser sets the file's weight axis to it.
 */
export function loadBundledFonts(): Promise<unknown> {
  const loads: Array<Promise<unknown>> = [];
  for (const [family, entry] of Object.entries(FONT_MANIFEST)) {
    for (const [weight, { files }] of Object.entries(entry.weights)) {
      for (const { file, unicodeRange, format } of files) {
        loads.push(
          loadFont({
            family,
            url: staticFile(file),
            weight,
            format,
            ...(unicodeRange ? { unicodeRange } : {}),
          }),
        );
      }
    }
  }
  return Promise.all(loads);
}
