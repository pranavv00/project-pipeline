import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { expect, it, vi } from "vitest";
import { cover } from "../src/covers";
import { sampleFrame } from "../src/screens/styles/frame";

it("uses the settled part of the first scene even if a third of the video lands on a cut", () => {
  const frame = sampleFrame({
    fps: 30,
    scenes: [
      { startMs: 0, endMs: 2500 },
      { startMs: 2500, endMs: 5000 },
      { startMs: 5000, endMs: 7500 },
    ],
  });
  expect(frame).toBeGreaterThan(37);
  expect(frame).toBeLessThan(60);
});

it("serves cached, display-sized covers from the demo world", async () => {
  const load = vi.fn(() =>
    readFile(resolve(import.meta.dirname, "../../../packages/workflows/src/demo/media/demo/0.png")),
  );
  for (const [size, width] of [
    ["hero", 600],
    ["row", 192],
    ["strip", 384],
  ] as const) {
    const image = await cover("sample", size, load);
    expect(await cover("sample", size, load)).toBe(image);
    const measured = execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "stream=width", "-of", "csv=p=0", "pipe:0"],
      { input: image, encoding: "utf8" },
    );
    expect(Number(measured)).toBe(width);
  }
  expect(load).toHaveBeenCalledTimes(3);
});
