import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPlan, EditPlan } from "@studio/core";
import { checkRender, mixReelAudio } from "@studio/media";
import { PNG } from "pngjs";
import { beforeAll, describe, expect, it } from "vitest";
import { renderReel } from "../../src/driver/reel";
import {
  buildEditorialWindows,
  cameraAtMs,
  captionStateAtMs,
  EDITORIAL_LAYOUTS,
  faceRectPx,
  framingAtFrame,
  layoutCaption,
  layoutMinimalEmphasis,
  rectsOverlap,
} from "../../src/reel";
import { makeEditorialFixturePlan, makeMinimalFixturePlan, makeSyntheticCutClip } from "./fixtures";

const workDir = mkdtempSync(join(tmpdir(), "studio-reel-render-"));
const cutFile = join(workDir, "cut.mp4");

function extractFramePng(videoFile: string, frameIndex: number, outFile: string) {
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    videoFile,
    "-vf",
    `select=eq(n\\,${frameIndex})`,
    "-fps_mode",
    "passthrough",
    "-frames:v",
    "1",
    outFile,
  ]);
}

function frameMd5s(videoFile: string): string[] {
  return execFileSync("ffmpeg", ["-v", "error", "-i", videoFile, "-f", "framemd5", "-"])
    .toString()
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.split(",").at(-1)!.trim());
}

/** Measures mean absolute RGB difference inside `rect` between two PNG files. */
function meanDiffInRect(
  fileA: string,
  fileB: string,
  rect: { x: number; y: number; w: number; h: number },
): number {
  const a = PNG.sync.read(readFileSync(fileA));
  const b = PNG.sync.read(readFileSync(fileB));
  let diff = 0;
  let count = 0;
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(a.width, Math.ceil(rect.x + rect.w));
  const y1 = Math.min(a.height, Math.ceil(rect.y + rect.h));
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const i = (y * a.width + x) * 4;
      diff +=
        Math.abs(a.data[i]! - b.data[i]!) +
        Math.abs(a.data[i + 1]! - b.data[i + 1]!) +
        Math.abs(a.data[i + 2]! - b.data[i + 2]!);
      count += 3;
    }
  }
  return count ? diff / count : 0;
}

/** Counts bright ink pixels inside `rect` (to confirm white captions or settled stat text are drawn). */
function brightPixelShare(
  file: string,
  rect: { x: number; y: number; w: number; h: number },
): number {
  const png = PNG.sync.read(readFileSync(file));
  let bright = 0;
  let total = 0;
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(png.width, Math.ceil(rect.x + rect.w));
  const y1 = Math.min(png.height, Math.ceil(rect.y + rect.h));
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const i = (y * png.width + x) * 4;
      const lum = 0.2126 * png.data[i]! + 0.7152 * png.data[i + 1]! + 0.0722 * png.data[i + 2]!;
      if (lum > 180) bright++;
      total++;
    }
  }
  return total ? bright / total : 0;
}

beforeAll(() => {
  makeSyntheticCutClip(cutFile, 8);
});

describe("real reel renders", () => {
  it("renders minimal and editorial looks, verifies captions, counter end state, face clearance and determinism", async () => {
    const minimalPlan = makeMinimalFixturePlan();
    const editorialPlan = makeEditorialFixturePlan();

    const minA = await renderReel({
      plan: minimalPlan,
      cutFile,
      aspect: "9:16",
      outDir: join(workDir, "min-a"),
      cacheDir: join(workDir, "cache-min-a"),
    });
    expect(minA.width).toBe(1080);
    expect(minA.height).toBe(1920);
    expect(minA.fps).toBe(30);
    expect(minA.scenes.map((s) => s.sceneId)).toEqual(["B1", "B2", "B3", "B4"]);

    const minProbe = execFileSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-count_frames",
      "-show_entries",
      "stream=nb_read_frames,width,height",
      "-of",
      "csv=p=0",
      minA.file,
    ])
      .toString()
      .trim();
    expect(minProbe).toBe(`1080,1920,${minA.frames}`);

    // Audio must be absent (visual reel only; mixer adds sound afterwards).
    const audioStreams = execFileSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "a",
      "-show_entries",
      "stream=codec_type",
      "-of",
      "csv=p=0",
      minA.file,
    ])
      .toString()
      .trim();
    expect(audioStreams).toBe("");

    // Caption midpoint visibly differs from bare source frame and has ink inside its box.
    for (const [i, group] of minimalPlan.captions.groups.entries()) {
      const midMs = Math.floor((group.startMs + group.endMs) / 2);
      const midFrame = Math.min(minA.frames - 1, Math.round((midMs * 30) / 1000));
      const renderedPng = join(workDir, `min-cap-${i}.png`);
      const rawPng = join(workDir, `raw-cap-${i}.png`);
      extractFramePng(minA.file, midFrame, renderedPng);
      extractFramePng(cutFile, midFrame, rawPng);
      const resolved = framingAtFrame(minimalPlan, "9:16", midFrame, 30);
      const camera = cameraAtMs(minimalPlan.camera, resolved.cutMs);
      const face = faceRectPx(resolved.key, 1080, 1920, camera.scale);
      const state = captionStateAtMs(
        minimalPlan.captions,
        minimalPlan.transcript.words,
        resolved.cutMs,
        minimalPlan.cut.cutDurationMs,
      )!;
      const box =
        group.keyWords.length > 0
          ? layoutMinimalEmphasis(minimalPlan, i, group.keyWords[0]!, face, 1080, 1920).box
          : layoutCaption(state, {
              fontKey: "sans",
              weight: 400,
              targetSize: 58,
              x: 64,
              top: 1396,
              width: 864,
              minTop: 220,
              maxBottom: 1760,
              face,
            }).box;
      if (face) expect(rectsOverlap(box, face)).toBe(false);
      expect(meanDiffInRect(renderedPng, rawPng, box)).toBeGreaterThan(8);
    }

    // Final frame has the last group held and fully lit.
    const lastPng = join(workDir, "min-last.png");
    const lastRawPng = join(workDir, "raw-last.png");
    extractFramePng(minA.file, minA.frames - 1, lastPng);
    extractFramePng(cutFile, minA.frames - 1, lastRawPng);
    expect(meanDiffInRect(lastPng, lastRawPng, { x: 64, y: 1396, w: 864, h: 120 })).toBeGreaterThan(
      8,
    );

    // Stat cutaway's last frame shows its settled value ("40 lakh") identically to 100 ms earlier.
    const statCut = minimalPlan.cutaways.find((c) => c.graphic === "stat")!;
    const statLastFrame = Math.round(((statCut.endMs - 34) * 30) / 1000);
    const statPrevFrame = statLastFrame - 3;
    const statLastPng = join(workDir, "stat-last.png");
    const statPrevPng = join(workDir, "stat-prev.png");
    extractFramePng(minA.file, statLastFrame, statLastPng);
    extractFramePng(minA.file, statPrevFrame, statPrevPng);
    const statBox = { x: 130, y: 600, w: 820, h: 280 };
    expect(brightPixelShare(statLastPng, statBox)).toBeGreaterThan(0.05);
    expect(meanDiffInRect(statLastPng, statPrevPng, statBox)).toBeLessThan(1.5);

    // Determinism: two fresh renders of the same plan produce identical decoded frames.
    const minB = await renderReel({
      plan: minimalPlan,
      cutFile,
      aspect: "9:16",
      outDir: join(workDir, "min-b"),
      cacheDir: join(workDir, "cache-min-b"),
    });
    expect(frameMd5s(minB.file)).toEqual(frameMd5s(minA.file));

    // Editorial render + zero overlap between card and type box.
    const ed = await renderReel({
      plan: editorialPlan,
      cutFile,
      aspect: "9:16",
      outDir: join(workDir, "editorial"),
      cacheDir: join(workDir, "cache-ed"),
    });
    expect(ed.scenes.map((s) => s.sceneId)).toEqual(["B1", "B2", "B3", "B4"]);
    const edWindows = buildEditorialWindows(editorialPlan);
    // Undo the first frame's card tilt and scale when sampling both outer strips.
    // The 9:16 test pattern must fill the 430x560 window, including every edge column.
    const cardFrame = join(workDir, "editorial-card.png");
    extractFramePng(ed.file, 0, cardFrame);
    const png = PNG.sync.read(readFileSync(cardFrame));
    const pose = edWindows[0]!.cardPose;
    const angle = (pose.rot * Math.PI) / 180;
    for (const side of [-1, 1]) {
      for (let inset = 0; inset < Math.ceil(430 * 0.04); inset++) {
        const dx = side * (214.5 - inset);
        let lit = 0;
        for (let dy = -200; dy < 200; dy++) {
          const x = Math.floor(
            pose.x + 215 + 4 + pose.scale * (dx * Math.cos(angle) - dy * Math.sin(angle)),
          );
          const y = Math.floor(
            pose.y + 280 + pose.scale * (dx * Math.sin(angle) + dy * Math.cos(angle)),
          );
          const i = (y * png.width + x) * 4;
          if (Math.max(png.data[i]!, png.data[i + 1]!, png.data[i + 2]!) > 60) lit++;
        }
        expect(lit, `side ${side} column ${inset}`).toBeGreaterThan(200);
      }
    }
    for (const win of edWindows) {
      const layout = EDITORIAL_LAYOUTS[win.layoutIndex]!;
      expect(
        rectsOverlap(
          {
            x: layout.card.x,
            y: layout.card.y,
            w: 430 * layout.card.scale,
            h: 560 * layout.card.scale,
          },
          win.typeBox,
        ),
      ).toBe(false);
    }
  });
});

it("passes plan and finished-file checks for the minimal demo with its closing stat", async () => {
  const demo = new URL("../../../core/test/meaning/example.json", import.meta.url);
  const plan = EditPlan.parse(JSON.parse(readFileSync(demo, "utf8")));
  expect(checkPlan(plan).findings).toEqual([]);
  const source = join(workDir, "demo.mp4");

  // A varying envelope makes sync measurable in the same windows as recorded speech.
  // https://ffmpeg.org/ffmpeg-filters.html#sine
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    cutFile,
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:sample_rate=48000",
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-c:v",
    "copy",
    "-af",
    "volume='0.6+0.4*sin(5*t*t)':eval=frame",
    "-t",
    String(plan.cut.cutDurationMs / 1000),
    source,
  ]);
  const reel = await renderReel({
    plan,
    cutFile: source,
    aspect: "9:16",
    outDir: join(workDir, "demo"),
  });
  const mix = await mixReelAudio({
    voice: source,
    words: plan.transcript.words.map((w) => ({ startMs: w.cutStartMs, endMs: w.cutEndMs })),
    cues: [],
    output: join(workDir, "mix.wav"),
  });
  const file = join(workDir, "demo-final.mp4");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    reel.file,
    "-i",
    mix.output,
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    file,
  ]);
  expect((await checkRender({ file, cutFile: source, plan })).findings).toEqual([]);
});
