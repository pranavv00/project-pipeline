import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
if (existsSync("../../.env")) process.loadEnvFile("../../.env");
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_SERVER } from "next/constants.js";

// Next loads the server config after listen(), with PORT set to the actual port.
// https://nodejs.org/api/report.html#diagnostic-report
function loopbackOnly() {
  const listeners = process.report
    .getReport()
    .libuv.filter(
      (handle) =>
        handle.type === "tcp" &&
        handle.is_active &&
        !handle.remoteEndpoint &&
        handle.localEndpoint?.port === Number(process.env.PORT),
    );
  return (
    listeners.length > 0 &&
    listeners.every(
      ({ localEndpoint }) => localEndpoint.ip4?.startsWith("127.") || localEndpoint.ip6 === "::1",
    )
  );
}

function checkAccess() {
  const phrase = process.env.DASHBOARD_PASSPHRASE ?? "";
  if (phrase.trim()) {
    if ([...phrase].length < 12)
      throw new Error("DASHBOARD_PASSPHRASE must be at least 12 characters.");
    return;
  }
  const reasons = [];
  if (!loopbackOnly()) reasons.push("the listener is not verified as loopback");
  if ((process.env.PUBLISH_MODE || "dry_run") !== "dry_run")
    reasons.push("PUBLISH_MODE is not dry_run");
  if (process.env.DATABASE_URL) reasons.push("DATABASE_URL is set");
  if (reasons.length)
    throw new Error("Set DASHBOARD_PASSPHRASE because " + reasons.join(" and ") + ".");
}

// https://nextjs.org/docs/app/api-reference/config/next-config-js/serverExternalPackages
// PGlite locates its wasm and vector extension beside the driver, outside Next's chunks.
import { createRequire } from "node:module";
const driver = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const config = {
  // https://nextjs.org/docs/app/api-reference/config/next-config-js/output
  output: "standalone",
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  devIndicators: false,
  logging: { incomingRequests: false },
  webpack(config, { isServer }) {
    // https://webpack.js.org/configuration/resolve/#resolvealias
    // The player and composition must share a single React context across CJS and ESM.
    config.resolve.alias["remotion$"] = fileURLToPath(import.meta.resolve("remotion"));
    if (isServer) {
      // The publisher's media checks share a barrel with the local voice, whose native speech
      // runtime webpack cannot parse. The console never speaks, so leave it out of the server.
      config.resolve.alias["kokoro-js"] = false;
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

// https://nextjs.org/docs/app/api-reference/config/next-config-js#phase
/** Validate each server at startup, independent of the build environment. */
export default function dashboardConfig(phase) {
  if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_SERVER) checkAccess();
  return config;
}
