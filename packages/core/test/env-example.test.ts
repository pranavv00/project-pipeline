import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));

it("documents exactly the application settings, with a description for every assignment", () => {
  const keys = new Set<string>();
  for (const group of ["apps", "packages"]) {
    for (const pkg of readdirSync(join(root, group), { withFileTypes: true })) {
      if (!pkg.isDirectory() || pkg.name.startsWith(".")) continue;
      const src = join(root, group, pkg.name, "src");
      for (const path of readdirSync(src, { recursive: true, encoding: "utf8" })) {
        if (!/\.tsx?$/.test(path) || /\.(test|spec)\./.test(path) || path === "testing.ts")
          continue;
        const source = readFileSync(join(src, path), "utf8");
        for (const match of source.matchAll(/\benv(?:\.|\[["'])([A-Z][A-Z_0-9]*)\b/g))
          keys.add(match[1]!);
        for (const match of source.matchAll(/redirect\(["']([A-Z_]+)["']\)/g)) keys.add(match[1]!);
        // Indirect reads through config, OAuth field names, provider presets and destructuring.
        for (const match of source.matchAll(/\bkey:\s*"([A-Z][A-Z_0-9]*_API_KEY)"/g))
          keys.add(match[1]!);
        for (const pattern of [
          /const EnvSchema = z\.object\(\{([\s\S]*?)\n\}/g,
          /const OAUTH_ENV = \{([\s\S]*?)\n\}/g,
          /const \{([^{}]*)\} = (?:process\.)?env\b/g,
        ]) {
          for (const block of source.matchAll(pattern)) {
            const fields = block[1]!.replace(/\/\/.*$/gm, "");
            for (const key of fields.match(/\b[A-Z][A-Z_0-9]+\b/g) ?? []) keys.add(key);
          }
        }
      }
    }
  }
  keys.delete("NODE_ENV"); // Set by Next and vitest, never by the operator.
  keys.delete("PATH"); // Inherited shell search path, never set by Studio.
  keys.delete("ELECTRON_RUN_AS_NODE"); // Set for the editors' programs inside the desktop app.
  const lines = readFileSync(join(root, ".env.example"), "utf8").split("\n");
  const actual: string[] = [];
  lines.forEach((line, index) => {
    if (!line || (line.startsWith("#") && !/^# [A-Z_]+=/.test(line))) return;
    expect(lines[index - 1], line).toMatch(/^# \S/);
    actual.push(line.replace(/^# /, "").split("=")[0]!);
  });
  expect(actual.sort()).toEqual([...keys].sort());
});
