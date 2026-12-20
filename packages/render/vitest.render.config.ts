import { defineConfig } from "vitest/config";

/** Real renders in a headless browser. Slow, so kept out of `pnpm check`: run `pnpm test:render`. */
export default defineConfig({
  test: {
    include: ["packages/render/test/**/*.render.ts"],
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});
