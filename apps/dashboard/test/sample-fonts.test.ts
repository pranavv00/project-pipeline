// The samples on Styles draw with the render package's own faces. This test writes the sheet that
// declares them (run vitest with -u after packages/render adds a font) and fails when it is behind.
import { readFile } from "node:fs/promises";
import { format } from "prettier";
import { expect, it } from "vitest";

const manifest = new URL(
  "../../../packages/render/src/fonts/manifest.generated.json",
  import.meta.url,
);

type Files = { file: string; format: string; unicodeRange?: string }[];
interface Family {
  weights: Record<string, { files: Files }>;
}

it("declares every face the render package bundles", async () => {
  const families = JSON.parse(await readFile(manifest, "utf8")) as Record<string, Family>;
  const faces = Object.entries(families).flatMap(([family, { weights }]) =>
    Object.entries(weights).flatMap(([weight, { files }]) =>
      files.map(({ file, format: kind, unicodeRange }) =>
        [
          "@font-face {",
          `  font-family: "${family}";`,
          `  font-weight: ${weight};`,
          "  font-display: swap;",
          `  src: url("../../../../../packages/render/public/${file}") format("${kind}");`,
          ...(unicodeRange ? [`  unicode-range: ${unicodeRange};`] : []),
          "}",
        ].join("\n"),
      ),
    ),
  );
  const sheet = await format(
    "/* Written by test/sample-fonts.test.ts. A browser fetches a face only when a sample uses it. */\n" +
      faces.join("\n"),
    { parser: "css", printWidth: 100 },
  );
  await expect(sheet).toMatchFileSnapshot("../src/screens/styles/sample-fonts.css");
});
