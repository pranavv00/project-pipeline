import { existsSync, globSync, statSync } from "node:fs";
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

function findBrowser(): string | undefined {
  const explicit = process.env.REMOTION_BROWSER_EXECUTABLE;
  const candidates = explicit
    ? [explicit]
    : [
        globSync("node_modules/.remotion/chrome-headless-shell/**/chrome-headless-shell")[0],
        shell && resolve(root, shell),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
      ];
  return candidates.find((file) => file && existsSync(file));
}

/**
 * The browser production renders with: an explicit path, the project's headless
 * shell, or an installed Chrome. A missing browser must fail here, because
 * Remotion would otherwise download one.
 */
export function localBrowser(): string {
  const executable = findBrowser();
  if (!executable)
    throw new Error("Install Chrome or set REMOTION_BROWSER_EXECUTABLE to a local headless shell");
  return resolve(executable);
}

/** Changes when another browser is used or an installed one updates itself in place. */
export function browserIdentity(): string {
  const executable = findBrowser();
  if (!executable) return "none";
  const { size, mtimeMs } = statSync(executable);
  return JSON.stringify([resolve(executable), size, mtimeMs]);
}

/** Launch options for a browser. macOS sandboxes may disallow the ports the headless shell's children use. */
export function launchOptions(browserExecutable: string) {
  return {
    browserExecutable,
    chromiumOptions:
      process.platform === "darwin" && browserExecutable.endsWith("chrome-headless-shell")
        ? { flags: { "single-process": true, "disable-gpu": true } }
        : {},
  };
}
