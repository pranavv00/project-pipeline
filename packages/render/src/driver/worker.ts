import { existsSync, globSync } from "node:fs";
import { resolve } from "node:path";
import { subscribe } from "node:diagnostics_channel";
import type { ChildProcess } from "node:child_process";
import { openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { bundleProject, COMPOSITION_IDS, sceneFrames, stillProps, videoProps } from "../index";
import type { Job } from "./renderer";

// Track detached browser groups even when startup hangs before openBrowser resolves.
// https://nodejs.org/api/diagnostics_channel.html#child-process
subscribe("child_process", (message) => {
  const child = (message as { process: ChildProcess }).process;
  child.once("spawn", () => {
    const pid = child.pid!;
    process.send?.(pid);
    child.once("exit", () => process.send?.(-pid));
  });
});
let serveUrl: string;
let browser: Awaited<ReturnType<typeof openBrowser>> | undefined;

// Use an explicit shell, the project cache, or an installed browser. A
// missing browser must not start a network download during production.
// https://www.remotion.dev/docs/renderer/open-browser
// https://nodejs.org/api/fs.html#fsglobsyncpattern-options
function localBrowser() {
  const executable =
    process.env.REMOTION_BROWSER_EXECUTABLE ??
    globSync("node_modules/.remotion/chrome-headless-shell/**/chrome-headless-shell")[0] ??
    [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/usr/bin/google-chrome",
      "/usr/bin/chromium",
    ].find((file) => existsSync(file));
  if (!executable)
    throw new Error("Install Chrome or set REMOTION_BROWSER_EXECUTABLE to a local headless shell");
  return resolve(executable);
}

let browserExecutable: string;
async function run(job: Job) {
  if (job.kind === "bundle") {
    serveUrl = await bundleProject({ outDir: job.directory });
    return;
  }
  if (job.kind === "close") {
    await browser?.close({ silent: true });
    return;
  }
  browserExecutable ??= localBrowser();
  browser ??= await openBrowser("chrome", {
    browserExecutable,
    // macOS sandboxes may disallow the Mach ports used by child renderers.
    chromiumOptions:
      process.platform === "darwin" && browserExecutable.endsWith("chrome-headless-shell")
        ? { flags: { "single-process": true, "disable-gpu": true } }
        : {},
  });
  const { input, index, output } = job;
  const scene = input.scenes[index]!;
  const { from, durationInFrames } = sceneFrames(scene, input.fps);
  const common = {
    serveUrl,
    puppeteerInstance: browser,
    browserExecutable,
    licenseKey: "free-license" as const,
  };
  // https://www.remotion.dev/docs/renderer/select-composition
  if (job.kind === "video") {
    const inputProps = videoProps(input);
    const composition = await selectComposition({
      ...common,
      id: COMPOSITION_IDS.video,
      inputProps,
    });
    // Both ends are inclusive. https://www.remotion.dev/docs/renderer/render-media
    await renderMedia({
      ...common,
      inputProps,
      composition,
      outputLocation: output,
      codec: "h264",
      muted: true,
      concurrency: 4,
      frameRange: [from, from + durationInFrames - 1],
    });
  } else {
    // https://www.remotion.dev/docs/renderer/render-still
    const inputProps = stillProps(
      input,
      scene.id,
      job.frame ?? Math.floor(durationInFrames * 0.65),
    );
    const composition = await selectComposition({
      ...common,
      id: COMPOSITION_IDS.still,
      inputProps,
    });
    await renderStill({ ...common, inputProps, composition, output, imageFormat: "png" });
  }
}
process.on("disconnect", () => process.exit());
process.on("message", (job: Job) => {
  void run(job).then(
    () => {
      process.send?.(null, () => {
        if (job.kind === "close") process.exit();
      });
    },
    (err: unknown) => process.send?.(String(err)),
  );
});
