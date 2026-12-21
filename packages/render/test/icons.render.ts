import { mkdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { expect, it } from "vitest";
import { browserOptions } from "../src/browser";

// The normal still jobs require a scene component ID. Bundle only the proof
// and use the same still renderer without adding a scene to the public schema.
// https://www.remotion.dev/docs/bundle
// https://www.remotion.dev/docs/renderer/render-still
it("renders the labelled icon sheet under 400 kB", async () => {
  const rootDir = resolve(import.meta.dirname, "..");
  const serveUrl = await bundle({
    entryPoint: join(rootDir, "src/remotion/icons/sheet.tsx"),
    rootDir,
    enableCaching: false,
  });
  const options = { ...browserOptions, serveUrl };
  const composition = await selectComposition({ ...options, id: "Icons" });
  const dir = join(rootDir, "docs/icons");
  await mkdir(dir, { recursive: true });
  const output = join(dir, "sheet.jpg");
  await renderStill({ ...options, composition, output, imageFormat: "jpeg", jpegQuality: 90 });
  const { size } = await stat(output);
  console.log(`${output} (${size} bytes)`);
  expect(size).toBeGreaterThan(0);
  expect(size).toBeLessThan(400_000);
});
