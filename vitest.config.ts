import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/{src,test}/**/*.test.{ts,tsx}", "apps/*/{src,test}/**/*.test.{ts,tsx}"],
    // Embedded Postgres takes a moment to boot on a cold start.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
