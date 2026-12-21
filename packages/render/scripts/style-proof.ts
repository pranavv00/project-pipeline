/**
 * Proof for the style looks: for each look, a still of every scene in its
 * scripted preview (English and Hindi, 9:16 and 16:9), then the preview
 * rendered as a video and six frames taken from the file. Writes to
 * packages/render/docs/styles/<look>/. Usage:
 *   pnpm --filter @studio/render style-proof [look ...] [--no-video] [--video-only] [--specimen-only]
 * Each look also gets a type specimen (specimen.png): ₹, digits and the
 * Devanagari stress lines in the look's faces.
 */
import { browserOptions } from "../src/browser";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { LOOK_STYLE_SPECS } from "@studio/db";
import type { AspectRatio, Language } from "@studio/core";
import { bundleProject, COMPOSITION_IDS, stillProps } from "../src/index";
import { stylePreview } from "../src/samples";
import { sceneFrames, videoFrames } from "../src/remotion/scene";
import { LOOK_NAMES, loadTokens, lookTokens } from "../src/tokens";
import { previewCover } from "../src/style-previews";

const args = process.argv.slice(2);
const looks = args.filter((a) => !a.startsWith("--"));
const noVideo = args.includes("--no-video");
const videoOnly = args.includes("--video-only");
const specimenOnly = args.includes("--specimen-only");
const root = join(import.meta.dirname, "..", "docs", "styles");

const serveUrl = await bundleProject();
const browser = await openBrowser("chrome", browserOptions);
const brand = loadTokens("demo");
try {
  for (const look of looks.length ? looks : LOOK_NAMES) {
    const dir = join(root, look);
    mkdirSync(dir, { recursive: true });
    if (!videoOnly) {
      const inputProps = { tokens: lookTokens(look, brand), look };
      const composition = await selectComposition({
        ...browserOptions,
        serveUrl,
        id: COMPOSITION_IDS.specimen,
        inputProps,
        puppeteerInstance: browser,
      });
      const file = join(dir, "specimen.png");
      await renderStill({
        ...browserOptions,
        composition,
        serveUrl,
        inputProps,
        output: file,
        puppeteerInstance: browser,
      });
      console.log(file);
    }
    if (specimenOnly) continue;
    const spec = LOOK_STYLE_SPECS[look as keyof typeof LOOK_STYLE_SPECS];
    if (!spec) throw new Error("No seeded style for " + look);
    for (const language of ["en", "hi"] as Language[]) {
      for (const aspect of ["9:16", "16:9"] as AspectRatio[]) {
        const input = stylePreview(spec, brand, aspect, language);
        const tag = `${language}-${aspect.replace(":", "x")}`;
        if (!videoOnly) {
          for (const scene of input.scenes) {
            const { durationInFrames } = sceneFrames(scene, input.fps);
            // The settled frame: everything built and every number landed, just before the scene leaves.
            const exit = Math.ceil((input.tokens.motion.exitMs / 1000) * input.fps);
            const props = stillProps(input, scene.id, Math.max(0, durationInFrames - exit - 3));
            const composition = await selectComposition({
              ...browserOptions,
              serveUrl,
              id: COMPOSITION_IDS.still,
              inputProps: props,
              puppeteerInstance: browser,
            });
            const file = join(dir, "scenes", tag, `${scene.id}-${scene.component}.png`);
            mkdirSync(join(dir, "scenes", tag), { recursive: true });
            await renderStill({
              ...browserOptions,
              composition,
              serveUrl,
              inputProps: props,
              output: file,
              puppeteerInstance: browser,
            });
            console.log(file);
          }
          const coverProps = { input, ...previewCover(look, language)! };
          const coverComp = await selectComposition({
            ...browserOptions,
            serveUrl,
            id: COMPOSITION_IDS.cover,
            inputProps: coverProps,
            puppeteerInstance: browser,
          });
          const cover = join(dir, `cover-${tag}.png`);
          await renderStill({
            ...browserOptions,
            composition: coverComp,
            serveUrl,
            inputProps: coverProps,
            output: cover,
            puppeteerInstance: browser,
          });
          console.log(cover);
        }
        if (noVideo) continue;
        const composition = await selectComposition({
          ...browserOptions,
          serveUrl,
          id: COMPOSITION_IDS.video,
          inputProps: input,
          puppeteerInstance: browser,
        });
        const video = join(dir, `preview-${tag}.mp4`);
        await renderMedia({
          ...browserOptions,
          composition,
          serveUrl,
          codec: "h264",
          inputProps: input,
          outputLocation: video,
          puppeteerInstance: browser,
          crf: 23,
          concurrency: 4,
          licenseKey: "free-license",
        });
        const total = videoFrames(input);
        const frames = join(dir, "frames", tag);
        rmSync(frames, { recursive: true, force: true });
        mkdirSync(frames, { recursive: true });
        // Six frames from the file: the first, then spread through to the end card.
        const picks = [0, 0.18, 0.36, 0.55, 0.75, 0.96].map((f) =>
          Math.min(total - 1, Math.round(f * total)),
        );
        for (const [i, frame] of picks.entries()) {
          execFileSync("ffmpeg", [
            "-v",
            "error",
            "-y",
            "-i",
            video,
            "-vf",
            `select=eq(n\\,${frame})`,
            "-fps_mode",
            "passthrough",
            "-frames:v",
            "1",
            join(frames, `${i + 1}-f${String(frame).padStart(4, "0")}.png`),
          ]);
        }
        console.log(video);
      }
    }
  }
} finally {
  await browser.close({ silent: true });
}
