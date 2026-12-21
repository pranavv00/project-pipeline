import { browserOptions } from "./browser";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openBrowser, renderStill, selectComposition } from "@remotion/renderer";
import {
  COMPONENT_IDS,
  type AspectRatio,
  type ComponentId,
  type Language,
  type RenderInput,
} from "@studio/core";
import { bundleProject, COMPOSITION_IDS, stillProps } from "./index";
import { busiestFrame } from "./busiest";
import { sampleInput } from "./samples";
import { loadTokens } from "./tokens";

export interface StillJob {
  tokens: string;
  language: Language;
  aspect: AspectRatio;
  component: ComponentId;
  captionStyle: RenderInput["captionStyle"];
}

/** One still per component per aspect, for the demo brand and the Hindi sample brand. */
export function allStillJobs(aspects: readonly AspectRatio[] = ["9:16", "16:9"]): StillJob[] {
  const brands = [
    { tokens: "demo", language: "en", captionStyle: "word_by_word" },
    { tokens: "sample-hindi", language: "hi", captionStyle: "phrase_block" },
  ] as const;
  return brands.flatMap((b) =>
    aspects.flatMap((aspect) => COMPONENT_IDS.map((component) => ({ ...b, aspect, component }))),
  );
}

/**
 * Renders each job as a PNG at `outDir/<tokens>/<aspect>/<component>.png`.
 * The frame is late in the scene, after every element has built in, with the
 * caption of the moment showing. Bundles once and reuses one browser:
 * https://www.remotion.dev/docs/renderer/render-still
 */
export async function renderStills(
  jobs: StillJob[],
  outDir: string,
  log: (msg: string) => void = () => {},
) {
  const serveUrl = await bundleProject();
  const browser = await openBrowser("chrome", browserOptions);
  const files: Array<StillJob & { file: string }> = [];
  try {
    for (const job of jobs) {
      const input = sampleInput({
        components: [job.component],
        aspect: job.aspect,
        tokens: loadTokens(job.tokens),
        language: job.language,
        captionStyle: job.captionStyle,
      });
      const inputProps = stillProps(input, "S1", busiestFrame(input.scenes[0]!, input.fps));
      const composition = await selectComposition({
        ...browserOptions,
        serveUrl,
        id: COMPOSITION_IDS.still,
        inputProps,
        puppeteerInstance: browser,
      });
      const dir = join(outDir, job.tokens, job.aspect.replace(":", "x"));
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${job.component}.png`);
      await renderStill({
        ...browserOptions,
        composition,
        serveUrl,
        inputProps,
        output: file,
        puppeteerInstance: browser,
      });
      files.push({ ...job, file });
      log(file);
    }
  } finally {
    await browser.close({ silent: true });
  }
  return files;
}
