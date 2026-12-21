import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
if (existsSync("../../.env")) process.loadEnvFile("../../.env");
if (process.env.PUBLISH_MODE === "live" && !process.env.DASHBOARD_PASSPHRASE?.trim())
  throw new Error("Set DASHBOARD_PASSPHRASE before starting the live dashboard.");
// https://nextjs.org/docs/app/api-reference/config/next-config-js/serverExternalPackages
// PGlite locates its wasm and vector extension beside the driver, outside Next's chunks.
import { createRequire } from "node:module";
const driver = createRequire(new URL("../../packages/db/package.json", import.meta.url));
export default {
  devIndicators: false,
  logging: { incomingRequests: false },
  webpack(config, { isServer }) {
    // https://webpack.js.org/configuration/resolve/#resolvealias
    // The player and composition must share a single React context across CJS and ESM.
    config.resolve.alias["remotion$"] = fileURLToPath(import.meta.resolve("remotion"));
    if (isServer) {
      // Learning helpers import the agents barrel. Keep the CLI-only collectors out of Next.
      config.module.rules.push({ test: /packages\/agents\/src\/.*\.ts$/, sideEffects: false });
      config.externals.push(
        Object.fromEntries(
          ["pg", "@electric-sql/pglite", "@electric-sql/pglite-pgvector"].map((name) => [
            name,
            "commonjs " + driver.resolve(name),
          ]),
        ),
      );
      config.module.parser.javascript.url = false;
    }
    return config;
  },
};
