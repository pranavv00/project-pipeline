/**
 * Renders the `minimal` and `editorial` reel looks over a synthetic FFmpeg
 * test clip (`testsrc2` + moving face shape), writes a synthetic-only contact
 * sheet to `packages/render/docs/reel/sheet.jpg` (< 400 kB), and writes
 * side-by-side comparison sheets beside frames sampled in place from
 * `/Users/apple/Developer/video-studio/<LOOKS[id].reference>` under
 * `.studio/proofs/reel/` (git-ignored). No kit frame ever enters the repo.
 *
 * Usage: node --import tsx packages/render/scripts/compare-reel.ts
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { LOOKS, type LookId } from "@studio/core";
import { renderReel } from "../src/driver/reel";
import {
  makeEditorialFixturePlan,
  makeMinimalFixturePlan,
  makeSyntheticCutClip,
} from "../test/reel/fixtures";

const KINOEDITS_ROOT = "/Users/apple/Developer/video-studio";
const repoRoot = resolve(import.meta.dirname, "..", "..", "..");
const proofsDir = join(repoRoot, ".studio", "proofs", "reel");
const docsDir = join(import.meta.dirname, "..", "docs", "reel");

mkdirSync(proofsDir, { recursive: true });
mkdirSync(docsDir, { recursive: true });

const cutFile = join(proofsDir, "test-clip.mp4");
makeSyntheticCutClip(cutFile, 8);

const looks = [
  { id: "minimal" as const satisfies LookId, plan: makeMinimalFixturePlan() },
  { id: "editorial" as const satisfies LookId, plan: makeEditorialFixturePlan() },
];

const sampleFractions = [0.05, 0.3, 0.65, 0.96];
const sampledDirs: Record<string, string> = {};

for (const { id, plan } of looks) {
  const outDir = join(proofsDir, id);
  const start = Date.now();
  const result = await renderReel({
    plan,
    cutFile,
    aspect: "9:16",
    outDir,
    cacheDir: join(proofsDir, `chunks-${id}`),
  });
  const elapsedSec = (Date.now() - start) / 1000;
  const durationSec = result.durationMs / 1000;
  console.log(
    `${id}: rendered ${durationSec.toFixed(2)}s in ${elapsedSec.toFixed(2)}s (${(elapsedSec / durationSec).toFixed(2)} s/s) -> ${result.file}`,
  );

  // Sample 4 frames from our synthetic render.
  const framesDir = join(proofsDir, `frames-${id}`);
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });
  for (const [i, frac] of sampleFractions.entries()) {
    const n = Math.min(result.frames - 1, Math.round(frac * result.frames));
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-i",
      result.file,
      "-vf",
      `select=eq(n\\,${n}),scale=270:480`,
      "-fps_mode",
      "passthrough",
      "-frames:v",
      "1",
      join(framesDir, `${i}.png`),
    ]);
  }
  sampledDirs[id] = framesDir;

  // Attempt side-by-side comparison against kit output read in place (never copied into repo).
  const refPath = join(KINOEDITS_ROOT, LOOKS[id].reference ?? "");
  try {
    if (!existsSync(refPath)) {
      console.warn(`${id}: reference not found or unreadable at ${refPath}`);
      continue;
    }
    const refFrames = execFileSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-count_packets",
      "-show_entries",
      "stream=nb_read_packets",
      "-of",
      "csv=p=0",
      refPath,
    ])
      .toString()
      .trim();
    const refCount = Math.max(1, Number(refFrames) || 1);
    const refDir = join(proofsDir, `ref-${id}`);
    rmSync(refDir, { recursive: true, force: true });
    mkdirSync(refDir, { recursive: true });
    const inputs: string[] = [];
    for (const [i, frac] of sampleFractions.entries()) {
      const n = Math.min(refCount - 1, Math.round(frac * refCount));
      const refPng = join(refDir, `${i}.png`);
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-y",
        "-i",
        refPath,
        "-vf",
        `select=eq(n\\,${n}),scale=270:480:force_original_aspect_ratio=decrease,pad=270:480:(ow-iw)/2:(oh-ih)/2:black`,
        "-fps_mode",
        "passthrough",
        "-frames:v",
        "1",
        refPng,
      ]);
      inputs.push("-i", join(framesDir, `${i}.png`), "-i", refPng);
    }
    const compareSheet = join(proofsDir, `compare-${id}.jpg`);
    // Row per look: left = Studio render over synthetic clip, right = kit output frame.
    const rowFilters = sampleFractions
      .map((_, i) => `[${i * 2}:v][${i * 2 + 1}:v]hstack=inputs=2[r${i}]`)
      .join(";");
    const stackRows = `${sampleFractions.map((_, i) => `[r${i}]`).join("")}vstack=inputs=${sampleFractions.length}`;
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-y",
      ...inputs,
      "-filter_complex",
      `${rowFilters};${stackRows}`,
      "-q:v",
      "5",
      compareSheet,
    ]);
    console.log(`${id}: wrote comparison sheet -> ${compareSheet}`);
  } catch (err) {
    console.warn(`${id}: could not sample reference ${refPath}: ${String(err)}`);
  }
}

// Synthetic-only sheet kept in docs (top row = minimal, bottom row = editorial).
const sheetInputs = [0, 1, 2, 3]
  .flatMap((i) => ["-i", join(sampledDirs.minimal!, `${i}.png`)])
  .concat([0, 1, 2, 3].flatMap((i) => ["-i", join(sampledDirs.editorial!, `${i}.png`)]));
const sheetPath = join(docsDir, "sheet.jpg");
execFileSync("ffmpeg", [
  "-v",
  "error",
  "-y",
  ...sheetInputs,
  "-filter_complex",
  "[0:v][1:v][2:v][3:v]hstack=inputs=4[top];[4:v][5:v][6:v][7:v]hstack=inputs=4[bot];[top][bot]vstack=inputs=2",
  "-q:v",
  "6",
  sheetPath,
]);
console.log(`synthetic sheet -> ${sheetPath} (${statSync(sheetPath).size} bytes)`);
