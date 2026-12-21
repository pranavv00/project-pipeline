import { globSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

// Match the production worker when tests start at the workspace root.
// https://www.remotion.dev/docs/renderer/open-browser
const root = fileURLToPath(new URL("../", import.meta.url));
const shell = globSync("node_modules/.remotion/chrome-headless-shell/**/chrome-headless-shell", {
  cwd: root,
})[0];
const browserExecutable =
  process.env.REMOTION_BROWSER_EXECUTABLE ?? (shell && resolve(root, shell));

/** Options shared by the browser and the calls which check the executable again. */
export const browserOptions = {
  browserExecutable,
  chromiumOptions:
    process.platform === "darwin" &&
    (!browserExecutable || browserExecutable.endsWith("chrome-headless-shell"))
      ? { flags: { "single-process": true, "disable-gpu": true } }
      : {},
};
