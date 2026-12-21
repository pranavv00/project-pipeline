import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../../..");
// Existing imports owned by other workstreams. Each exception covers one exact
// statement, never a directory, a second import or any vault construction.
const existing = new Set([
  'apps/cli/src/commands/operator-audit.verify3.test.ts:import { arrival, fixture } from "../../../../packages/publisher/src/simulation";',
  'apps/dashboard/src/actions.ts:import { slots } from "../../../packages/publisher/src/scheduler";',
  'apps/dashboard/test/dashboard.verify3.test.ts:import { arrival, fixture } from "../../../packages/publisher/src/simulation";',
  'apps/dashboard/test/dashboard.verify3.test.ts:import { createPublisher } from "../../../packages/publisher/src/index";',
  'apps/dashboard/test/dashboard.verify3.test.ts:import { prepareDelivery, approved } from "../../../packages/publisher/src/contracts";',
  'packages/workflows/src/pipeline/fixture.ts:import { fixture } from "../../../publisher/src/simulation";',
  'packages/workflows/src/results/activities.ts:import { reviewedVariants } from "../../../publisher/src/variants";',
  'packages/workflows/src/results/results.test.ts:import { arrival } from "../../../publisher/src/simulation";',
  'packages/workflows/src/review/activities.ts:import { marker, prepareDelivery } from "../../../publisher/src/contracts";',
  'packages/workflows/src/review/review.test.ts:import { approved } from "../../../publisher/src/contracts";',
  'packages/workflows/test/gate-secrets-audit.verify3.test.ts:import { approved } from "../../publisher/src/contracts";',
  'packages/workflows/test/gate-secrets-audit.verify3.test.ts:import { arrival, fixture } from "../../publisher/src/simulation";',
  'packages/workflows/test/production-review.verify3.test.ts:import { approved } from "../../publisher/src/contracts";',
  'packages/workflows/test/robustness-gate.test.ts:import { arrival, fixture } from "../../publisher/src/simulation";',
  'packages/workflows/test/robustness-health.temporal.spec.ts:import { arrival, fixture } from "../../publisher/src/simulation";',
  'packages/workflows/test/robustness-preflight.test.ts:import { arrival } from "../../publisher/src/simulation";',
]);

// https://nodejs.org/api/fs.html#fsreaddirsyncpath-options
function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (
      entry.name.startsWith(".") ||
      ["node_modules", "dist", "coverage", "out"].includes(entry.name) ||
      relative(root, path) === "packages/publisher"
    )
      continue;
    if (entry.isDirectory()) yield* sources(path);
    else if (entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name)) yield path;
  }
}

it("keeps publisher internals and vault construction inside the package", () => {
  const violations: string[] = [];
  const allowed = new Set(existing);
  for (const file of sources(root)) {
    const name = relative(root, file);
    const source = readFileSync(file, "utf8");
    if (/\b(?:vault|createVault|new\s+\w*Vault)\s*\(/.test(source)) violations.push(name);
    for (const match of source.matchAll(
      /(?:\bfrom\s*|\b(?:require|import)\s*\(?\s*)["'`](\.\.?\/[^"'`]*publisher\/src\/[^"'`]+)["'`]/g,
    )) {
      const line = source.slice(source.lastIndexOf("\n", match.index) + 1).split("\n")[0];
      if (!allowed.delete(name + ":" + line)) violations.push(name + ":" + match[1]);
    }
  }
  expect(violations).toEqual([]);
});
