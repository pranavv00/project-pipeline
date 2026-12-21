// One system: colours, type sizes and weights come from src/ui/tokens.css and nowhere else.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { expect, it } from "vitest";

const src = resolve(import.meta.dirname, "../src");
const sheets = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sheets(join(dir, e.name))
      : e.name.endsWith(".css")
        ? [join(dir, e.name)]
        : [],
  );
// Only the token sheet and the font faces may hold raw values.
const OWN_VALUES = new Set(["ui/tokens.css", "ui/fonts.css", "screens/styles/sample-fonts.css"]);
const RAW = [
  [/#[0-9a-f]{3,8}\b/i, "a hex colour"],
  [/\brgba?\(|\bhsla?\(|\boklch\(/, "a colour function"],
  [/font-size:\s*[\d.]+(px|rem)/, "a font size"],
  [/font-weight:\s*\d/, "a font weight"],
] as const;

it("styles every screen and part from the tokens only", () => {
  const found: string[] = [];
  for (const file of sheets(src)) {
    const name = relative(src, file);
    if (OWN_VALUES.has(name)) continue;
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        for (const [pattern, what] of RAW)
          if (pattern.test(line))
            found.push(`${name}:${i + 1} uses ${what} instead of a token: ${line.trim()}`);
      });
  }
  expect(found).toEqual([]);
});
