import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../../..");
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
  for (const file of sources(root)) {
    const name = relative(root, file);
    const source = readFileSync(file, "utf8");
    if (/\b(?:vault|createVault|new\s+\w*Vault)\s*\(/.test(source)) violations.push(name);
    for (const match of source.matchAll(
      /(?:\bfrom\s*|\b(?:require|import)\s*\(?\s*)["'`](\.\.?\/[^"'`]*publisher\/src\/[^"'`]+)["'`]/g,
    )) {
      violations.push(name + ":" + match[1]);
    }
  }
  expect(violations).toEqual([]);
});
