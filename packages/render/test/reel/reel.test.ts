import { writeFileSync } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { Cutaway, EditPlan, GRAPHICS, LOOKS, NO_CUTOUT_LOOKS } from "@studio/core";

// react-dom is installed without its optional declaration package.
// https://react.dev/reference/react-dom/server/renderToStaticMarkup
const { renderToStaticMarkup } = createRequire(import.meta.url)("react-dom/server") as {
  renderToStaticMarkup: (element: ReactElement) => string;
};
import { temporary } from "@studio/media/ffmpeg";
import {
  avoidFaceBox,
  beatFrameRange,
  beatScenes,
  buildEditorialWindows,
  cameraAtMs,
  captionGroupAtMs,
  captionStateAtMs,
  counterProgressAtMs,
  cutawayText,
  CutawayView,
  EDITORIAL_LAYOUTS,
  EditorialReel,
  faceRectPx,
  framingAtFrame,
  layoutCaption,
  layoutMinimalEmphasis,
  IMPLEMENTED_REEL_LOOKS,
  MIN_BODY_CAPTION_PX,
  MinimalReel,
  rectsOverlap,
  reelDurationInFrames,
  ReelIcon,
  reelMetadata,
  tornPolygon,
  videoCropStyle,
} from "../../src/reel";
import { ICONS } from "../../src/remotion/icons";
import { renderReel, type ReelRenderer } from "../../src/driver/reel";
import {
  makeEditorialFixturePlan,
  makeGraphicBeatFixture,
  makeMinimalFixturePlan,
  makeWordByWordCaptionTrack,
} from "./fixtures";

describe("reel footage layer", () => {
  it("maps frames to crops across three framing keys and two kept ranges", () => {
    const plan = makeMinimalFixturePlan();
    // Range 0: source 500..4000 -> cut 0..3500
    // Keys at source 0, 2500, 6500
    const start = framingAtFrame(plan, "9:16", 0, 30);
    expect(start.sourceMs).toBe(500);
    expect(start.keyIndex).toBe(0);

    // cut 1967 ms -> source 2467 ms (still key 0)
    const beforeKey1 = framingAtFrame(plan, "9:16", 59, 30);
    expect(beforeKey1.sourceMs).toBe(2467);
    expect(beforeKey1.keyIndex).toBe(0);

    // cut 2000 ms -> source 2500 ms (switches to key 1)
    const atKey1 = framingAtFrame(plan, "9:16", 60, 30);
    expect(atKey1.sourceMs).toBe(2500);
    expect(atKey1.keyIndex).toBe(1);

    // Cut join: cut 3500 ms -> source 5000 ms (jumps across removed 4000..5000, still key 1)
    const atJoin = framingAtFrame(plan, "9:16", 105, 30);
    expect(atJoin.sourceMs).toBe(5000);
    expect(atJoin.keyIndex).toBe(1);

    // cut 4967 ms -> source 6467 ms (still key 1)
    const beforeKey2 = framingAtFrame(plan, "9:16", 149, 30);
    expect(beforeKey2.sourceMs).toBe(6467);
    expect(beforeKey2.keyIndex).toBe(1);

    // cut 5000 ms -> source 6500 ms (switches to key 2)
    const atKey2 = framingAtFrame(plan, "9:16", 150, 30);
    expect(atKey2.sourceMs).toBe(6500);
    expect(atKey2.keyIndex).toBe(2);

    // Final frame clamps cleanly inside the edit
    const final = framingAtFrame(plan, "9:16", 240, 30);
    expect(final.cutMs).toBe(8000);
    expect(final.sourceMs).toBe(9500);
    expect(final.keyIndex).toBe(2);
  });

  it("positions the crop window to fill the viewport without distortion", () => {
    const plan = makeMinimalFixturePlan();
    const key = plan.framing[0]!.keys[2]!; // crop 0.1..0.9 x 0.04..0.84 (0.8 x 0.8)
    const style = videoCropStyle(key, 1080, 1920);
    expect(style.width).toBeCloseTo(1350, 3);
    expect(style.height).toBeCloseTo(2400, 3);
    expect(style.left).toBeCloseTo(-135, 3);
    expect(style.top).toBeCloseTo(-96, 3);
  });

  it("evaluates drift, crop_cut and punch camera moves on the wrapper", () => {
    const plan = makeMinimalFixturePlan();
    // drift 0..3500 (1.0 -> 1.03)
    expect(cameraAtMs(plan.camera, 0).scale).toBeCloseTo(1, 4);
    expect(cameraAtMs(plan.camera, 1750).scale).toBeCloseTo(1.015, 4);
    // crop_cut 3500..6500 (hard 1.14)
    expect(cameraAtMs(plan.camera, 3500).scale).toBeCloseTo(1.14, 4);
    // punch 6600..7100 (peaks at 1.08 near 140 ms, returns to 1.0 by 7100)
    expect(cameraAtMs(plan.camera, 6740).scale).toBeCloseTo(1.08, 2);
    expect(cameraAtMs(plan.camera, 7100).scale).toBeCloseTo(1, 4);
  });
});

describe("reel caption layer", () => {
  it("shows the right group at start, middle and end, nothing in a gap, and holds the final group fully lit", () => {
    const plan = makeMinimalFixturePlan();
    const { captions, transcript, cut } = plan;

    for (const [i, group] of captions.groups.entries()) {
      expect(captionGroupAtMs(captions, group.startMs, cut.cutDurationMs)?.groupIndex).toBe(i);
      const mid = Math.floor((group.startMs + group.endMs) / 2);
      expect(captionGroupAtMs(captions, mid, cut.cutDurationMs)?.groupIndex).toBe(i);
      expect(captionGroupAtMs(captions, group.endMs - 1, cut.cutDurationMs)?.groupIndex).toBe(i);
    }

    // Gaps between groups return null
    expect(captionGroupAtMs(captions, 1300, cut.cutDurationMs)).toBeNull();
    expect(captionGroupAtMs(captions, 1550, cut.cutDurationMs)).toBeNull();
    expect(captionGroupAtMs(captions, 1779, cut.cutDurationMs)).toBeNull();
    expect(captionGroupAtMs(captions, 4000, cut.cutDurationMs)).toBeNull();
    expect(captionGroupAtMs(captions, 6300, cut.cutDurationMs)).toBeNull();

    // Final frame holds the last group with every word fully lit
    const finalState = captionStateAtMs(captions, transcript.words, 7967, cut.cutDurationMs, true);
    expect(finalState?.groupIndex).toBe(3);
    expect(finalState?.heldToEnd).toBe(true);
    expect(finalState?.words.every((w) => w.lit === 1)).toBe(true);
  });

  it("illuminates words sequentially in word_by_word mode and marks plan keyWords only", () => {
    const plan = makeMinimalFixturePlan();
    const track = makeWordByWordCaptionTrack();
    // Inside group 0 (words 0..3): keyWords = [2]
    const state = captionStateAtMs(track, plan.transcript.words, 650, plan.cut.cutDurationMs);
    expect(state?.words.map((w) => w.isKey)).toEqual([false, false, true, false]);
    expect(state!.words[0]!.lit).toBe(1);
    expect(state!.words[1]!.lit).toBe(1);
    expect(state!.words[2]!.lit).toBeGreaterThan(0);
    expect(state!.words[2]!.lit).toBeLessThanOrEqual(1);
    expect(state!.words[3]!.lit).toBe(0);
  });

  it("returns null in typography mode", () => {
    const editorial = makeEditorialFixturePlan();
    expect(
      captionStateAtMs(
        editorial.captions,
        editorial.transcript.words,
        300,
        editorial.cut.cutDurationMs,
      ),
    ).toBeNull();
  });

  it("never drops body captions below 56 px and shifts clear of overlapping face boxes", () => {
    const plan = makeMinimalFixturePlan();
    const state = captionStateAtMs(
      plan.captions,
      plan.transcript.words,
      2500,
      plan.cut.cutDurationMs,
    )!;
    const lowFace = { x: 200, y: 1300, w: 420, h: 260 };
    const layout = layoutCaption(state, {
      fontKey: "sans",
      weight: 400,
      targetSize: 58,
      x: 64,
      top: 1396,
      width: 864,
      minTop: 220,
      maxBottom: 1760,
      face: lowFace,
    });
    expect(layout.fontSize).toBeGreaterThanOrEqual(MIN_BODY_CAPTION_PX);
    expect(rectsOverlap(layout.box, lowFace)).toBe(false);

    const moved = avoidFaceBox({ x: 64, y: 1396, w: 800, h: 120 }, lowFace, 220, 1760);
    expect(rectsOverlap(moved, lowFace)).toBe(false);
  });

  it("keeps the recipe's caption floor even in a narrow box", () => {
    expect(MIN_BODY_CAPTION_PX).toBe(56);
    const plan = makeMinimalFixturePlan();
    const state = captionStateAtMs(
      plan.captions,
      plan.transcript.words,
      2500,
      plan.cut.cutDurationMs,
    )!;
    const layout = layoutCaption(state, {
      fontKey: "sans",
      weight: 400,
      targetSize: 58,
      minSize: 20,
      x: 64,
      top: 1396,
      width: 200,
      minTop: 220,
      maxBottom: 1760,
      face: null,
    });
    expect(layout.fontSize).toBeGreaterThanOrEqual(56);
  });
});

describe("reel cutaways", () => {
  it("draws only text from its beat for every graphic in GRAPHICS", () => {
    const { beat, words } = makeGraphicBeatFixture();
    const allowedFromBeat = new Set([
      ...beat.numbers.map((n) => n.display),
      ...beat.items.map((i) => i.label),
      ...(beat.comparison ? [beat.comparison.left.label, beat.comparison.right.label] : []),
      ...words
        .slice(beat.words.first, beat.words.last + 1)
        .map((w) => w.roman.replace(/[.,!?;:]+$/u, "").toLocaleLowerCase("en-IN")),
    ]);

    for (const graphic of GRAPHICS) {
      const expected = cutawayText(beat, words, graphic);
      expect(expected.length, graphic).toBeGreaterThan(0);

      const html = renderToStaticMarkup(
        CutawayView({
          cutaway: Cutaway.parse({
            id: "C1",
            beat: beat.id,
            graphic,
            startMs: 1000,
            endMs: 3000,
            variant: 0,
          }),
          beat,
          words,
          cutMs: 2800,
          width: 1080,
          height: 1920,
        }),
      );
      // Extract visible text nodes from SSR markup and verify every token belongs to the beat.
      const textNodes = html
        .replace(/<[^>]+>/g, "|")
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean);
      expect(textNodes.length, `${graphic} rendered no text`).toBeGreaterThan(0);
      for (const node of textNodes) {
        const clean = node.replace(/\?$/u, "").toLocaleLowerCase("en-IN");
        expect(allowedFromBeat.has(clean), `${graphic} drew unexpected text "${node}"`).toBe(true);
      }
    }
  });

  it("finishes stat counters on their exact value before the card leaves", () => {
    const { beat, words } = makeGraphicBeatFixture();
    const startMs = 4400;
    const endMs = 6200;
    expect(counterProgressAtMs(startMs, endMs, startMs)).toBe(0);
    expect(counterProgressAtMs(startMs, endMs, endMs - 200)).toBe(1);
    const html = renderToStaticMarkup(
      CutawayView({
        cutaway: Cutaway.parse({
          id: "C2",
          beat: beat.id,
          graphic: "stat",
          startMs,
          endMs,
          variant: 0,
        }),
        beat,
        words,
        cutMs: endMs - 34,
        width: 1080,
        height: 1920,
      }),
    );
    expect(html).toContain('data-stat-value="40 lakh"');
    expect(html).toContain('data-stat-progress="1.000"');
  });

  it("renders deterministic torn polygons and variant styling", () => {
    expect(tornPolygon(0)).toBe(tornPolygon(0));
    expect(tornPolygon(0)).not.toBe(tornPolygon(13));
  });
});

describe("reel icons", () => {
  it("draws the shared kit icon for a known name", () => {
    const html = renderToStaticMarkup(createElement(ReelIcon, { name: "coin" }));
    expect(html).toContain(ICONS.coin.paths[0]);
    expect(html).toContain('data-reel-icon="coin"');
  });

  it("draws nothing for an unknown name", () => {
    const html = renderToStaticMarkup(createElement(ReelIcon, { name: "not-an-icon" }));
    expect(html).toBe("");
  });

  it("draws partially while drawProgress is below 1", () => {
    const html = renderToStaticMarkup(createElement(ReelIcon, { name: "coin", drawProgress: 0.5 }));
    expect(html).toContain('stroke-dashoffset="0.5"');
  });
});

describe("minimal and editorial looks", () => {
  it("keeps minimal emphasis and captions clear of the face box across the whole fixture plan", () => {
    const plan = makeMinimalFixturePlan();
    const frames = Math.round((plan.cut.cutDurationMs * 30) / 1000);
    for (let frame = 0; frame < frames; frame += 3) {
      const resolved = framingAtFrame(plan, "9:16", frame, 30);
      const camera = cameraAtMs(plan.camera, resolved.cutMs);
      const face = faceRectPx(resolved.key, 1080, 1920, camera.scale);
      const active = captionStateAtMs(
        plan.captions,
        plan.transcript.words,
        resolved.cutMs,
        plan.cut.cutDurationMs,
        frame === frames - 1,
      );
      if (!active) continue;
      if (active.group.keyWords.length > 0) {
        const emph = layoutMinimalEmphasis(
          plan,
          active.groupIndex,
          active.group.keyWords[0]!,
          face,
          1080,
          1920,
        );
        if (face) expect(rectsOverlap(emph.box, face)).toBe(false);
      }
    }
    // Check SSR markup suppresses ordinary caption when emphasis is shown.
    const html = renderToStaticMarkup(
      MinimalReel({
        plan,
        aspect: "9:16",
        cutSrc: "",
        frame: 15,
        fps: 30,
        width: 1080,
        height: 1920,
      }),
    );
    expect(html).toContain("data-reel-emphasis");
    expect(html).not.toContain('data-reel-caption-mode="phrase"');
  });

  it("never repeats editorial layouts back to back and never overlaps the card with the type box", () => {
    const plan = makeEditorialFixturePlan();
    const windows = buildEditorialWindows(plan);
    expect(windows).toHaveLength(plan.beats.length);
    for (let i = 1; i < windows.length; i++) {
      expect(windows[i]!.layoutIndex).not.toBe(windows[i - 1]!.layoutIndex);
    }
    for (const layout of EDITORIAL_LAYOUTS) {
      const cardRect = {
        x: layout.card.x,
        y: layout.card.y,
        w: 430 * layout.card.scale,
        h: 560 * layout.card.scale,
      };
      expect(rectsOverlap(cardRect, layout.type)).toBe(false);
    }
  });

  it("picks the largest fitting editorial layout and never repeats one", () => {
    const plan = makeEditorialFixturePlan();
    const windows = buildEditorialWindows(plan);
    expect(windows).toHaveLength(plan.beats.length);
    for (let i = 0; i < windows.length; i++) {
      if (i > 0) expect(windows[i]!.layoutIndex).not.toBe(windows[i - 1]!.layoutIndex);
      expect(windows[i]!.fontSize).toBeGreaterThanOrEqual(56);
      expect(windows[i]!.fontSize).toBeLessThanOrEqual(120);
    }
  });

  it("editorial applies the plan's camera moves to its footage card", () => {
    const base = makeEditorialFixturePlan();
    const plan = EditPlan.parse({
      ...base,
      camera: [{ id: "M1", atMs: 1000, kind: "crop_cut", scale: 1.1, durationMs: 1000 }],
    });
    const at45 = renderToStaticMarkup(
      createElement(EditorialReel, {
        plan,
        aspect: "9:16",
        cutSrc: "",
        frame: 45,
        fps: 30,
        width: 1080,
        height: 1920,
      }),
    );
    expect(at45).toContain('data-camera-scale="1.1000"');
    const at0 = renderToStaticMarkup(
      createElement(EditorialReel, {
        plan,
        aspect: "9:16",
        cutSrc: "",
        frame: 0,
        fps: 30,
        width: 1080,
        height: 1920,
      }),
    );
    expect(at0).toContain('data-camera-scale="1.0000"');
  });

  it("editorial keeps its footage card gently moving during beat 0 without overlapping type", () => {
    const plan = makeEditorialFixturePlan();
    const readBox = (frame: number) => {
      const html = renderToStaticMarkup(
        createElement(EditorialReel, {
          plan,
          aspect: "9:16",
          cutSrc: "",
          frame,
          fps: 30,
          width: 1080,
          height: 1920,
        }),
      );
      const match = html.match(/data-reel-card-box="([^"]+)"/);
      expect(match).not.toBeNull();
      const [x, y, w, h] = match![1]!.split(",").map(Number);
      return { x: x!, y: y!, w: w!, h: h! };
    };
    const first = readBox(0);
    const later = readBox(12);
    expect(Math.hypot(later.x - first.x, later.y - first.y)).toBeGreaterThanOrEqual(4);
    const firstWin = buildEditorialWindows(plan)[0]!;
    for (const frame of [0, 12, 24, 36, 48, 60]) {
      expect(rectsOverlap(readBox(frame), firstWin.typeBox)).toBe(false);
    }
  });

  it("minimal grades with overlays and never filters the footage", () => {
    const plan = makeMinimalFixturePlan();
    const html = renderToStaticMarkup(
      createElement(MinimalReel, {
        plan,
        aspect: "9:16",
        cutSrc: "",
        frame: 30,
        fps: 30,
        width: 1080,
        height: 1920,
      }),
    );
    expect(html).toContain("radial-gradient(86% 62% at 50% 42%");
    const wrapperIdx = html.indexOf("data-reel-footage-wrapper");
    expect(wrapperIdx).toBeGreaterThanOrEqual(0);
    const openIdx = html.lastIndexOf("<div", wrapperIdx);
    const cameraIdx = html.indexOf("data-reel-camera-wrapper", wrapperIdx);
    expect(cameraIdx).toBeGreaterThan(wrapperIdx);
    const tagRe = /<\/?div\b/g;
    tagRe.lastIndex = html.indexOf(">", html.lastIndexOf("<div", cameraIdx)) + 1;
    let depth = 1;
    let endIdx = -1;
    for (let m = tagRe.exec(html); m; m = tagRe.exec(html)) {
      depth += m[0] === "</div" ? -1 : 1;
      if (depth === 0) {
        endIdx = html.indexOf(">", m.index) + 1;
        break;
      }
    }
    expect(endIdx).toBeGreaterThan(cameraIdx);
    const slice = html.slice(openIdx, endIdx);
    expect(slice).not.toContain("filter:");
  });

  it("tiles the full edit with one beatScene entry per beat", () => {
    const plan = makeMinimalFixturePlan();
    const scenes = beatScenes(plan);
    expect(scenes.map((s) => s.sceneId)).toEqual(["B1", "B2", "B3", "B4"]);
    expect(scenes[0]!.startMs).toBe(0);
    expect(scenes.at(-1)!.endMs).toBe(plan.cut.cutDurationMs);
    for (let i = 1; i < scenes.length; i++) {
      expect(scenes[i]!.startMs).toBe(scenes[i - 1]!.endMs);
    }
  });

  it("sizes the reel from the plan", () => {
    const plan = makeMinimalFixturePlan();
    const meta = reelMetadata({ props: { plan, aspect: "9:16", cutSrc: "" } });
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1920);
    expect(meta.fps).toBe(30);
    expect(meta.durationInFrames).toBe(Math.round((plan.cut.cutDurationMs * 30) / 1000));
  });

  it("refuses an aspect the plan does not lay out", () => {
    const plan = makeMinimalFixturePlan();
    expect(() => reelMetadata({ props: { plan, aspect: "16:9", cutSrc: "" } })).toThrow(
      "edit plan has no layout for aspect 16:9",
    );
  });

  it("beat frame ranges tile every frame once", () => {
    const plan = makeMinimalFixturePlan();
    const scenes = beatScenes(plan);
    const total = reelDurationInFrames(plan, 30);
    const ranges = scenes.map((scene) => beatFrameRange(scene, 30, total));
    expect(ranges[0]![0]).toBe(0);
    expect(ranges.at(-1)![1]).toBe(total - 1);
    for (let i = 1; i < ranges.length; i++) {
      expect(ranges[i]![0]).toBe(ranges[i - 1]![1] + 1);
    }
  });
});

describe("reel render driver checkpoints", () => {
  it("resumes after a mid-reel crash without redoing finished beat chunks", async () => {
    await temporary(async (dir) => {
      const cutFile = join(dir, "cut.mp4");
      const cacheDir = join(dir, "cache");
      await writeFile(cutFile, "fake-mp4-bytes");
      const plan = makeMinimalFixturePlan();
      const renderedRanges: string[] = [];
      let failOnce = true;

      // Stub concatVideos by keeping one beat or using a real test hook via checkpointReelBeat directly.
      const { checkpointReelBeat } = await import("../../src/driver/reel");
      const { beatFrameRange, reelDurationInFrames } = await import("../../src/reel/composition");
      const scenes = beatScenes(plan);
      const total = reelDurationInFrames(plan, 30);

      const renderer: ReelRenderer = {
        kill: vi.fn(),
        run(job) {
          if (job.kind === "beat") {
            renderedRanges.push(job.frameRange.join("-"));
            writeFileSync(job.output, "chunk");
            if (failOnce && renderedRanges.length === 2) {
              failOnce = false;
              return Promise.reject(new Error("simulated crash"));
            }
          }
          return Promise.resolve();
        },
      };

      const runAll = async () => {
        for (const scene of scenes) {
          await checkpointReelBeat(renderer, {
            plan,
            aspect: "9:16",
            cutSrc: "reel/test.mp4",
            cutSha256: "f".repeat(64),
            scene,
            frameRange: beatFrameRange(scene, 30, total),
            cacheDir,
            timeoutMs: 1000,
            fingerprint: "fp1",
            owner: "own1",
          });
        }
      };

      await expect(runAll()).rejects.toThrow("simulated crash");
      expect(await readdir(cacheDir)).toHaveLength(1);
      renderedRanges.length = 0;
      await runAll();
      // First beat was already cached; beats 2, 3 and 4 render.
      expect(renderedRanges).toHaveLength(3);
      expect(await readdir(cacheDir)).toHaveLength(4);
    });
  });

  for (const id of NO_CUTOUT_LOOKS.filter(
    (id) => !IMPLEMENTED_REEL_LOOKS.some((look) => look === id),
  )) {
    it(`refuses a valid plan whose look ${id} is not drawn yet`, async () => {
      await temporary(async (dir) => {
        const cutFile = join(dir, "cut.mp4");
        await writeFile(cutFile, "fake-mp4-bytes");
        const plan = makeMinimalFixturePlan();
        const unsupportedPlan = EditPlan.parse({
          ...plan,
          look: { ...plan.look, id },
          captions: { ...plan.captions, mode: LOOKS[id].captions.mode },
        });
        await expect(
          renderReel({ plan: unsupportedPlan, cutFile, aspect: "9:16", outDir: join(dir, "out") }),
        ).rejects.toThrow(`reel look "${id}" is not implemented yet`);
      });
    });
  }

  it("kills a hung reel renderer on timeout and leaves no partial checkpoint", async () => {
    await temporary(async (dir) => {
      const { checkpointReelBeat } = await import("../../src/driver/reel");
      const plan = makeMinimalFixturePlan();
      const kill = vi.fn();
      const renderer: ReelRenderer = { kill, run: () => new Promise(() => {}) };
      await expect(
        checkpointReelBeat(renderer, {
          plan,
          aspect: "9:16",
          cutSrc: "reel/test.mp4",
          cutSha256: "f".repeat(64),
          scene: beatScenes(plan)[0]!,
          frameRange: [0, 30],
          cacheDir: dir,
          timeoutMs: 25,
          fingerprint: "fp1",
          owner: "own1",
        }),
      ).rejects.toThrow("timed out");
      expect(kill).toHaveBeenCalledOnce();
      expect(await readdir(dir)).toEqual([]);
    });
  });

  it("returns one scene per beat from a fake renderer", async () => {
    await temporary(async (dir) => {
      const cutFile = join(dir, "cut.mp4");
      const outDir = join(dir, "out");
      const cacheDir = join(dir, "cache");
      await writeFile(cutFile, "fake");
      const plan = makeMinimalFixturePlan();
      const scenes = beatScenes(plan);
      const total = reelDurationInFrames(plan, 30);
      const beatRanges: Array<[number, number]> = [];
      const renderer: ReelRenderer = {
        kill: vi.fn(),
        async run(job) {
          if (job.kind === "beat") {
            beatRanges.push(job.frameRange);
            await writeFile(job.output, "chunk");
          }
        },
      };
      await expect(
        renderReel({ plan, cutFile, aspect: "9:16", outDir, cacheDir }, renderer),
      ).rejects.toThrow();
      expect(beatRanges).toEqual(scenes.map((scene) => beatFrameRange(scene, 30, total)));
      expect(beatRanges).toHaveLength(4);
      expect(beatRanges.at(-1)![1]).toBe(239);
    });
  });
});

it("preserves the English I in a lowercase caption and on the editorial page", () => {
  for (const plan of [makeMinimalFixturePlan(), makeEditorialFixturePlan()]) {
    for (const [i, roman] of ["if", "i", "told", "you"].entries()) {
      Object.assign(plan.transcript.words[i]!, { language: "en", roman, heard: roman });
    }
    const markup = renderToStaticMarkup(
      createElement(plan.look.id === "minimal" ? MinimalReel : EditorialReel, {
        plan,
        aspect: "9:16",
        cutSrc: "",
        frame: 30,
        fps: 30,
        width: 1080,
        height: 1920,
      }),
    );
    expect(markup.replace(/<[^>]+>/g, "").replace(/\s/g, "")).toContain("ifItoldyou");
    expect(plan.transcript.words[1]!.heard).toBe("i");
  }
});

it("sets a long opening in large measured pages with no missing words or prolonged lead-in", () => {
  const plan = makeEditorialFixturePlan();
  const opening = plan.beats[0]!;
  plan.beats = [{ ...opening, words: { first: 0, last: 16 }, emphasis: 12 }];
  const pages = buildEditorialWindows(plan);
  expect(pages.length).toBeGreaterThan(1);
  expect(pages.flatMap((page) => page.words.map((w) => w.index))).toEqual(
    plan.transcript.words.map((_, i) => i),
  );
  for (const page of pages) {
    expect(page.words.length).toBeLessThanOrEqual(9);
    expect(page.fontSize).toBeGreaterThanOrEqual(74);
    expect(page.lines.flat().some((entry) => entry.index === page.emphasisIndex)).toBe(true);
    expect(
      page.words[page.leadCount]!.word.cutStartMs - page.words[0]!.word.cutStartMs,
    ).toBeLessThanOrEqual(600);
    expect(page.lines.length * page.fontSize * 1.05).toBeLessThanOrEqual(page.typeBox.h);
  }
});
