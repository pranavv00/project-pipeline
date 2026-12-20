import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { ThumbnailText, type DesignTokens } from "@studio/core";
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
    process.env.REMOTION_BROWSER_EXECUTABLE,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].find((p) => p && existsSync(p));
  const browser = await openBrowser("chrome", { browserExecutable });
  const paths: string[] = [];
  try {
    for (const [variant, text] of headlines.entries()) {
      const inputProps = { tokens, text, variant };
      const options = { serveUrl, inputProps, puppeteerInstance: browser, browserExecutable };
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
