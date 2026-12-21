import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/workflows/test/*.temporal.spec.ts", "apps/cli/test/*.temporal.spec.ts"],
    hookTimeout: 180_000,
    testTimeout: 60_000,
  },
});
