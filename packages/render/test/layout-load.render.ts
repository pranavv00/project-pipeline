import { execFileSync } from "node:child_process";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { openBrowser, renderMedia, selectComposition } from "@remotion/renderer";
import { temporary } from "@studio/media/ffmpeg";
import { expect, it } from "vitest";
import { FONT_MANIFEST } from "../src/fonts/manifest";
import { browserOptions } from "../src/browser";
import { bundleProject, COMPOSITION_IDS, loadTokens, sampleInput } from "../src/index";
import { sceneTextMetrics } from "../src/text-metrics";

type Browser = Awaited<ReturnType<typeof openBrowser>>;
type Page = Awaited<ReturnType<Browser["newPage"]>>;

// Inspect the actual glyphs after capture so the probe cannot give layout extra time.
// https://chromedevtools.github.io/devtools-protocol/tot/CSS/#method-getPlatformFontsForNode
async function inspect(page: Page) {
  const box = await page.evaluate(() => {
    const block = Array.from(document.querySelectorAll("div")).find(
      (el) => el.style.whiteSpace === "pre" && el.textContent?.includes("TypeScript"),
    )!;
    const word = block.querySelector("span") ?? block.firstElementChild!.firstElementChild!;
    word.setAttribute("data-probe", "");
    const { x, y, width, height } = block.getBoundingClientRect();
    return {
      lines: Array.from(block.children, (el) => el.textContent),
      rect: { x, y, width, height },
      size: block.style.fontSize,
      delayed: document.documentElement.dataset.delayed === "yes",
    };
  });
  // Remotion types only the protocol methods its own renderer calls.
  const client = page._client() as unknown as {
    send(
      method: string,
      params?: object,
    ): Promise<{
      value: {
        root: { nodeId: number };
        nodeId: number;
        fonts: { familyName: string; isCustomFont: boolean; glyphCount: number }[];
      };
    }>;
  };
  await client.send("DOM.enable");
  await client.send("CSS.enable");
  const { root } = (await client.send("DOM.getDocument")).value;
  const { nodeId } = (
    await client.send("DOM.querySelector", { nodeId: root.nodeId, selector: "[data-probe]" })
  ).value;
  const { fonts } = (await client.send("CSS.getPlatformFontsForNode", { nodeId })).value;
  return { ...box, fonts };
}

async function render(serveUrl: string, dir: string, slow: boolean) {
  const input = sampleInput({
    components: ["source_card", "headline_card"],
    tokens: loadTokens("demo"),
    aspect: "9:16",
    language: "en",
    captionStyle: "word_by_word",
    transitions: false,
  });
  input.scenes[0]!.props = {
    publisher: "Tech in 24 Lab",
    headline: "TypeScript 6.1 nightly with the experimental Content Mapper API",
  };
  input.scenes[1]!.props = {
    headline: "We tried TypeScript 6.1's nightly build with its experimental Content",
  };
  const metrics = await sceneTextMetrics(input);
  const browser = await openBrowser("chrome", browserOptions);
  const boxes: Awaited<ReturnType<typeof inspect>>[] = [];
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (options) => {
    const page = await newPage(options);
    if (slow)
      await page.evaluateOnNewDocument(() => {
        const fetch = window.fetch.bind(window);
        window.fetch = async (...args) => {
          const response = await fetch(...args);
          if (response.url.includes("/fonts/")) {
            await new Promise((resolve) => setTimeout(resolve, 600));
            document.documentElement.dataset.delayed = "yes";
          }
          return response;
        };
      });
    const client = page._client();
    const send = client.send.bind(client);
    client.send = async (method, ...args) => {
      const result = await send(method, ...args);
      if (method === "Page.captureScreenshot") boxes.push(await inspect(page));
      return result;
    };
    return page;
  };
  try {
    const options = { ...browserOptions, serveUrl, inputProps: input, puppeteerInstance: browser };
    const composition = await selectComposition({ ...options, id: COMPOSITION_IDS.video });
    const frames = [];
    for (const frame of [50, 140]) {
      const outputLocation = join(dir, frame + ".mp4");
      // https://www.remotion.dev/docs/renderer/render-media
      await renderMedia({
        ...options,
        composition,
        outputLocation,
        frameRange: [frame, frame],
        codec: "h264",
        muted: true,
        concurrency: 1,
        licenseKey: "free-license",
      });
      frames.push(
        execFileSync("ffmpeg", ["-v", "error", "-i", outputLocation, "-f", "md5", "-"]).toString(),
      );
    }
    expect(boxes).toHaveLength(2);
    for (const [i, box] of boxes.entries()) {
      expect(box.delayed).toBe(slow);
      expect(box.lines).toEqual(metrics[i]!.blocks.find((b) => b.key === "headline")!.lines);
      expect(box.fonts).toHaveLength(1);
      expect(box.fonts[0]!.familyName).toMatch(i ? /^Bricolage Grotesque/ : /^Inter/);
      expect(box.fonts[0]!.isCustomFont).toBe(true);
      expect(box.fonts[0]!.glyphCount).toBeGreaterThan(0);
    }
    return {
      frames,
      metrics,
      boxes: boxes.map(({ lines, rect, size, fonts }) => ({ lines, rect, size, fonts })),
    };
  } finally {
    await browser.close({ silent: true });
  }
}

it("keeps the recorded and repair headlines whole with delayed bundled fonts", async () => {
  await temporary(async (dir) => {
    const serveUrl = await bundleProject({ outDir: join(dir, "bundle") });
    const quiet = await render(serveUrl, dir, false);
    expect(await render(serveUrl, dir, true)).toEqual(quiet);
    for (const box of quiet.boxes) expect(box.lines.join(" ")).toContain(" experimental Content");

    // The temporary bundle is disposable. A missing face must stop capture.
    const face = FONT_MANIFEST["Bricolage Grotesque"]!.weights["800"]!.files[0]!;
    const path = join(serveUrl, "public", face.file);
    await rename(path, path + ".missing");
    await expect(render(serveUrl, dir, false)).rejects.toThrow(/bricolage|font|404/i);
  });
});
