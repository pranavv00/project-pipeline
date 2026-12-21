import { browserOptions } from "./src/browser.ts";
import { defineConfig } from "vitest/config";

/**
 * Real renders in a headless browser. Slow, so kept out of `pnpm check`: run
 * `pnpm test:render`. It also runs the worst-case layout and style tests, so
 * one command proves both the geometry and the pixels.
 */
export default defineConfig({
  test: {
    fileParallelism: false,
    env: browserOptions.browserExecutable
      ? { REMOTION_BROWSER_EXECUTABLE: browserOptions.browserExecutable }
      : {},
    include: [
      "packages/render/test/**/*.render.ts",
      "packages/workflows/test/**/*.render.ts",
      "packages/render/test/layout.test.ts",
      "packages/render/test/styles.test.ts",
      "packages/render/test/components.test.ts",
    ],
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});
