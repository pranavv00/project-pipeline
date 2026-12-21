import { sceneFrame } from "../src/remotion/motion";
import { browserOptions } from "../src/browser";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openBrowser, renderStill, selectComposition } from "@remotion/renderer";
import { COMPONENT_IDS, RENDER_SIZES, type AspectRatio } from "@studio/core";
import { LOOK_STYLE_SPECS } from "@studio/db";
import { bundleProject, COMPOSITION_IDS, stillProps } from "../src/index";
import { makeStage, type Rect } from "../src/layout/safe-area";
import { sceneFrames, sceneContext } from "../src/remotion/scene";
import { sampleInput, sampleVoicedLine, stylePreview } from "../src/samples";
import { previewCover } from "../src/style-previews";
import { longestProps, fill } from "./longest";
import { checkTexts, checkNoOverlap } from "./text-geometry";
import { COMPONENTS } from "../src/remotion/components";
import { captionLayout } from "../src/remotion/caption-layer";
import type { ComponentDef } from "../src/remotion/component-types";
import { tokensForStyle, loadTokens } from "../src/tokens";

const out = mkdtempSync(join(tmpdir(), "studio-styles-"));

/** Distinct colours and light-dark spread inside an area: a blank or flat frame has neither. */
function pictureStats(file: string, area: Rect) {
  const png = PNG.sync.read(readFileSync(file));
  const colours = new Set<number>();
  let min = 255;
  let max = 0;
  for (let y = Math.ceil(area.y); y < area.y + area.h; y += 3)
    for (let x = Math.ceil(area.x); x < area.x + area.w; x += 3) {
      const i = (y * png.width + x) * 4;
      const [r, g, b] = [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!];
      colours.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      min = Math.min(min, lum);
      max = Math.max(max, lum);
    }
  return { width: png.width, height: png.height, colours: colours.size, spread: max - min };
}

describe("style looks, rendered", () => {
  let serveUrl = "";
  let browser: Awaited<ReturnType<typeof openBrowser>>;
  const brand = loadTokens("demo");

  beforeAll(async () => {
    serveUrl = await bundleProject();
    browser = await openBrowser("chrome", browserOptions);
  });
  afterAll(async () => {
    await browser?.close({ silent: true });
  });

  for (const [slug, spec] of Object.entries(LOOK_STYLE_SPECS)) {
    const longest = longestProps("devanagari");
    for (const component of COMPONENT_IDS) {
      it(`${slug} · ${component} · longest Hindi portrait still`, async () => {
        const input = sampleInput({
          aspect: "9:16",
          language: "hi",
          tokens: tokensForStyle(brand, spec),
          captionStyle: spec.captionStyle,
          components: [component],
          sceneMs: 6000,
        });
        const scene = input.scenes[0]!;
        scene.props = { ...longest[component] };
        const narration = Array.from({ length: 14 }, (_, i) => fill(14, "devanagari", i)).join(" ");
        input.lines = [sampleVoicedLine("L1", narration, 0, 6000)];
        const frame = 150;
        const ctx = sceneContext(input, scene);
        const def = COMPONENTS[component] as ComponentDef<typeof component>;
        const { texts } = def.layout(longest[component], ctx, sceneFrame(frame, ctx));
        const caption = captionLayout(input, (frame * 1000) / input.fps);
        const blocks = caption ? { ...texts, narration: caption.block } : texts;
        checkTexts(blocks, ctx.stage, component);
        checkNoOverlap(blocks, component);
        const options = {
          ...browserOptions,
          serveUrl,
          puppeteerInstance: browser,
          inputProps: stillProps(input, scene.id, frame),
        };
        const composition = await selectComposition({ ...options, id: COMPOSITION_IDS.still });
        const file = join(out, `${slug}-long-${component}.png`);
        await renderStill({ ...options, composition, output: file });
        expect(pictureStats(file, ctx.stage.content).spread).toBeGreaterThan(80);
      });
    }
    it(`${slug}: every scene of the Hindi 9:16 preview and both covers render, sized right and not blank`, async () => {
      // Hindi in 9:16 is the narrowest, tallest case each look has.
      const aspect: AspectRatio = "9:16";
      const input = stylePreview(spec, brand, aspect, "hi");
      const area = makeStage(aspect, input.tokens.captions, { withCaptions: true }).content;
      for (const scene of input.scenes) {
        const { durationInFrames } = sceneFrames(scene, input.fps);
        const inputProps = stillProps(input, scene.id, durationInFrames - 12);
        const composition = await selectComposition({
          ...browserOptions,
          serveUrl,
          id: COMPOSITION_IDS.still,
          inputProps,
          puppeteerInstance: browser,
        });
        const file = join(out, `${slug}-${scene.id}.png`);
        await renderStill({
          ...browserOptions,
          composition,
          serveUrl,
          inputProps,
          output: file,
          puppeteerInstance: browser,
        });
        const stats = pictureStats(file, area);
        const label = `${slug} ${scene.id} ${scene.component}`;
        expect({ width: stats.width, height: stats.height }, label).toEqual(RENDER_SIZES[aspect]);
        expect(stats.colours, `${label} has too few colours`).toBeGreaterThan(30);
        expect(stats.spread, `${label} has no contrast`).toBeGreaterThan(110);
      }
      for (const coverAspect of ["9:16", "16:9"] as AspectRatio[]) {
        const coverInput = stylePreview(spec, brand, coverAspect, "en");
        const inputProps = { input: coverInput, ...previewCover(slug, "en")! };
        const composition = await selectComposition({
          ...browserOptions,
          serveUrl,
          id: COMPOSITION_IDS.cover,
          inputProps,
          puppeteerInstance: browser,
        });
        expect({ width: composition.width, height: composition.height }).toEqual(
          RENDER_SIZES[coverAspect],
        );
        const file = join(out, `${slug}-cover-${coverAspect.replace(":", "x")}.png`);
        await renderStill({
          ...browserOptions,
          composition,
          serveUrl,
          inputProps,
          output: file,
          puppeteerInstance: browser,
        });
        const { width, height } = RENDER_SIZES[coverAspect];
        const stats = pictureStats(file, { x: 0, y: 0, w: width, h: height });
        expect(stats.colours, `${slug} cover has too few colours`).toBeGreaterThan(30);
        expect(stats.spread, `${slug} cover has no contrast`).toBeGreaterThan(110);
      }
    });
  }
});
