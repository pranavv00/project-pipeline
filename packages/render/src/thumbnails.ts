import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { ThumbnailText, type DesignTokens } from "@studio/core";
import { browserOptions } from "./browser";
export { loadTokens } from "./tokens";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
let bundled: Promise<string> | undefined;

/** Render three PNGs with one browser and the brand's bundled fonts. */
export async function renderThumbnails(
  tokens: DesignTokens,
  texts: string[],
  dir: string,
): Promise<string[]> {
  if (texts.length !== 3) throw new Error("Expected three thumbnail variants");
  const headlines = texts.map((t) => ThumbnailText.parse(t));
  await mkdir(dir, { recursive: true });
  // https://www.remotion.dev/docs/bundle
  const { bundle } = await import("@remotion/bundler");
  const { openBrowser, selectComposition, renderStill } = await import("@remotion/renderer");
  bundled ??= bundle({
    rootDir,
    entryPoint: join(rootDir, "src/remotion/thumbnail/index.tsx"),
    publicDir: join(rootDir, "public"),
  }).catch((error: unknown) => {
    bundled = undefined;
    throw error;
  });
  const serveUrl = await bundled;
  // Prefer an installed browser for offline use. https://www.remotion.dev/docs/renderer/open-browser
  const browserExecutable = [
    browserOptions.browserExecutable,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].find((p) => p && existsSync(p));
  // Use the still renderer’s macOS flags for the headless shell, never for desktop Chrome.
  const launch =
    browserExecutable === browserOptions.browserExecutable ? browserOptions : { browserExecutable };
  const browser = await openBrowser("chrome", launch);
  const paths: string[] = [];
  try {
    for (const [variant, text] of headlines.entries()) {
      const inputProps = { tokens, text, variant };
      const options = { ...launch, serveUrl, inputProps, puppeteerInstance: browser };
      // https://www.remotion.dev/docs/renderer/render-still
      const composition = await selectComposition({ ...options, id: "Thumbnail" });
      const output = join(dir, `thumbnail-${variant}.png`);
      await renderStill({ ...options, composition, output, imageFormat: "png" });
      paths.push(output);
    }
    return paths;
  } finally {
    await browser.close({ silent: true });
  }
}
