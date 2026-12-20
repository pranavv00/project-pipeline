import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const pkgDir = fileURLToPath(new URL("..", import.meta.url));

async function sourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((e) => e.isFile() && /\.(ts|tsx|mts|js|mjs)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name));
}

describe("packages/agents boundaries", () => {
  it("does not depend on the publisher", async () => {
    const pkg = JSON.parse(await readFile(join(pkgDir, "package.json"), "utf8")) as Record<
      string,
      unknown
    >;
    for (const field of [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ]) {
      expect(Object.keys((pkg[field] as Record<string, string> | undefined) ?? {})).not.toContain(
        "@studio/publisher",
      );
    }
  });

  it("never imports the publisher, in any source file", async () => {
    const offenders: string[] = [];
    for (const file of await sourceFiles(join(pkgDir, "src"))) {
      if (/@studio\/publisher|packages\/publisher/.test(await readFile(file, "utf8")))
        offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
