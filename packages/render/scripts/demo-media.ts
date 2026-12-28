// Renders the clips and covers bundled with the demo world: for each simulated desk, five seconds
// in its own colours, naming its style and then showing the graphic that sets the style apart.
// Every opening says it is simulated.
//   pnpm --filter @studio/render demo-media [folder...]
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openBrowser, renderMedia, selectComposition } from "@remotion/renderer";
import { RenderInput, type StyleSpec } from "@studio/core";
import { DEMO_STYLE_SPECS } from "@studio/db";
import { bundleProject, COMPOSITION_IDS } from "../src/index";
import { stylePreview } from "../src/samples";
import { browserOptions } from "../src/browser";
// A script run by hand, and nothing in this package may depend on the demo world.
// eslint-disable-next-line studio/package-boundary
import { art, desks } from "../../workflows/src/demo/brands";

const media = fileURLToPath(new URL("../../workflows/src/demo/media/", import.meta.url));
const news = {
  slug: "demo",
  name: "Tech in 24",
  language: "en",
  style: "News in 24 hours",
  component: "timeline",
};
const all = [
  ...desks.map((d) => ({ ...d, folder: d.slug })),
  { ...news, folder: "demo" },
  { ...news, folder: "charts", style: "Explainer with charts", component: "stat_callout" },
];
const SPOKEN = "A demo video made by Studio.";
const asked = process.argv.slice(2);
const ffmpeg = (...args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);

const work = mkdtempSync(join(tmpdir(), "studio-demo-media-"));
const serveUrl = await bundleProject();
const browser = await openBrowser("chrome", browserOptions);
try {
  for (const desk of all.filter((d) => !asked.length || asked.includes(d.folder))) {
    const out = join(media, desk.folder);
    for (const [aspect, file, scale] of [
      ["9:16", "tall.mp4", 0.4],
      ["16:9", "wide.mp4", 0.4],
    ] as const) {
      const sample = stylePreview(
        // Two scenes, fewer than a real style may have.
        {
          ...DEMO_STYLE_SPECS["news-in-24-hours"],
          components: ["headline_card", desk.component as StyleSpec["components"][number]],
        },
        art(desk.slug),
        aspect,
        desk.language as "en",
      );
      const [opening, graphic] = sample.scenes;
      const input = RenderInput.parse({
        ...sample,
        // The opening names the style, so its sample words give way to its own.
        lines: sample.lines.map((line) => {
          if (!opening!.lineIds.includes(line.lineId)) return line;
          const words = SPOKEN.split(" ").map((text, i) => ({
            text,
            startMs: 200 + i * 300,
            endMs: 480 + i * 300,
          }));
          const captions = words.map((w) => ({ ...w, highlight: false }));
          return { ...line, spokenText: SPOKEN, words, captions };
        }),
        scenes: [
          {
            ...opening,
            props: {
              kicker: "Simulated",
              headline: desk.style,
              subhead: "A demo video for " + desk.name,
            },
          },
          graphic,
        ],
      });
      const composition = await selectComposition({
        ...browserOptions,
        serveUrl,
        id: COMPOSITION_IDS.video,
        inputProps: input,
        puppeteerInstance: browser,
      });
      const picture = join(work, file);
      await renderMedia({
        ...browserOptions,
        composition,
        serveUrl,
        codec: "h264",
        crf: 24,
        scale,
        muted: true,
        inputProps: input,
        outputLocation: picture,
        puppeteerInstance: browser,
        concurrency: 4,
        licenseKey: "free-license",
      });
      // A quiet chord, so the clips have a sound track like every real render. The publisher refuses edit lists.
      ffmpeg(
        ...["-i", picture, "-f", "lavfi", "-i"],
        "aevalsrc=0.05*(sin(2*PI*220*t)+sin(2*PI*277.2*t)+sin(2*PI*329.6*t)):s=48000:d=5",
        ...[
          "-c:v",
          "libx264",
          "-crf",
          "24",
          "-bf",
          "0",
          "-c:a",
          "aac",
          "-b:a",
          "48k",
          "-t",
          "5",
          "-map_metadata",
          "-1",
        ],
        ...["-movflags", "+faststart", "-use_editlist", "0", join(out, file)],
      );
      if (aspect === "16:9")
        for (const [i, at] of [1.6, 4.2, 3.6].entries())
          ffmpeg(
            ...["-ss", String(at), "-i", picture, "-frames:v", "1"],
            ...["-vf", "scale=640:360:flags=lanczos", join(out, i + ".png")],
          );
    }
    console.log(desk.folder);
  }
} finally {
  await browser.close({ silent: true });
  rmSync(work, { recursive: true, force: true });
}
process.exit(0);
