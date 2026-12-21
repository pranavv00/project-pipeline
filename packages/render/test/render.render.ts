import { browserOptions } from "../src/browser";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { beforeAll, describe, expect, it } from "vitest";
import { renderMedia, selectComposition } from "@remotion/renderer";
import { COMPONENT_IDS, RENDER_SIZES } from "@studio/core";
import { bundleProject, COMPOSITION_IDS, sampleInput, videoProps } from "../src/index";
import { allStillJobs, renderStills, type StillJob } from "../src/stills";
import { makeStage, type Rect } from "../src/layout/safe-area";
import { loadTokens } from "../src/tokens";

const out = mkdtempSync(join(tmpdir(), "studio-render-"));

/**
 * Not blank and not one flat colour, measured inside the scene's own area so
 * the caption band cannot make an empty scene pass: many distinct colours, and
 * the light-dark spread that text gives.
 */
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

describe("real renders", () => {
  let stills: Array<StillJob & { file: string }> = [];

  beforeAll(async () => {
    stills = await renderStills(allStillJobs(), join(out, "stills"));
  });

  it("renders one still per component, in both aspects, for both brands", () => {
    expect(stills).toHaveLength(COMPONENT_IDS.length * 2 * 2);
  });

  it("gives every still the right size, and none is blank or one flat colour", () => {
    for (const still of stills) {
      const tokens = loadTokens(still.tokens);
      const area = makeStage(still.aspect, tokens.captions, {
        withCaptions: still.component !== "kinetic_captions",
      }).content;
      const stats = pictureStats(still.file, area);
      const label = `${still.tokens} ${still.aspect} ${still.component}`;
      expect({ width: stats.width, height: stats.height }, label).toEqual(
        RENDER_SIZES[still.aspect],
      );
      expect(stats.colours, `${label} has too few colours`).toBeGreaterThan(40);
      expect(stats.spread, `${label} has no contrast`).toBeGreaterThan(120);
    }
  });

  it("renders the Video composition with the frame count its input asks for", async () => {
    const input = sampleInput({
      components: ["headline_card", "stat_callout", "end_card"],
      aspect: "16:9",
      tokens: loadTokens("demo"),
      language: "en",
      captionStyle: "word_by_word",
      sceneMs: 1000,
    });
    const serveUrl = await bundleProject();
    const inputProps = videoProps(input);
    const composition = await selectComposition({
      ...browserOptions,
      serveUrl,
      id: COMPOSITION_IDS.video,
      inputProps,
    });
    expect(composition.durationInFrames).toBe(90);
    expect({ width: composition.width, height: composition.height }).toEqual(RENDER_SIZES["16:9"]);
    const file = join(out, "video.mp4");
    await renderMedia({
      ...browserOptions,
      composition,
      serveUrl,
      codec: "h264",
      outputLocation: file,
      inputProps,
      muted: true,
      // A single operator qualifies for the Free License: https://www.remotion.dev/docs/license/faq
      licenseKey: "free-license",
    });
    const frames = execFileSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-count_frames",
      "-show_entries",
      "stream=nb_read_frames,width,height",
      "-of",
      "csv=p=0",
      file,
    ])
      .toString()
      .trim();
    expect(frames).toBe("1920,1080,90");
  });
});
