import { existsSync, globSync } from "node:fs";
import { copyFile, link, mkdir, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { subscribe } from "node:diagnostics_channel";
import { inspect } from "node:util";
import type { ChildProcess } from "node:child_process";
import { openBrowser, renderMedia, selectComposition } from "@remotion/renderer";
import type { AspectRatio, EditPlan } from "@studio/core";
import { bundleProject } from "../index";
import { REEL_COMPOSITION_ID, type ReelProps } from "./composition";

/** Jobs accepted by the supervised reel render worker. */
export type ReelJob =
  | { kind: "bundle"; directory: string; cutFile: string; cutAsset: string }
  | {
      kind: "beat";
      plan: EditPlan;
      aspect: AspectRatio;
      cutSrc: string;
      frameRange: [number, number];
      output: string;
    }
  | { kind: "close" };

// Track detached browser process groups so the parent can kill them on timeout.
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
let browserExecutable: string;

// Use an explicit executable, project cache, or locally installed Chrome — never download.
// https://www.remotion.dev/docs/renderer/open-browser
function localBrowser() {
  const executable =
    process.env.REMOTION_BROWSER_EXECUTABLE ??
    globSync("node_modules/.remotion/chrome-headless-shell/**/chrome-headless-shell")[0] ??
    [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/usr/bin/google-chrome",
      "/usr/bin/chromium",
    ].find((file) => existsSync(file));
  if (!executable) {
    throw new Error("Install Chrome or set REMOTION_BROWSER_EXECUTABLE to a local headless shell");
  }
  return resolve(executable);
}

/** Places the local cut file into the bundle's `public/` dir so `staticFile()` reads it offline. */
async function stageCutFile(bundleDir: string, cutFile: string, cutAsset: string) {
  const target = join(bundleDir, "public", cutAsset);
  await mkdir(dirname(target), { recursive: true });
  await rm(target, { force: true });
  try {
    await link(cutFile, target);
  } catch {
    await copyFile(cutFile, target);
  }
}

async function run(job: ReelJob) {
  if (job.kind === "bundle") {
    serveUrl = await bundleProject({ outDir: job.directory });
    await stageCutFile(job.directory, job.cutFile, job.cutAsset);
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
  const inputProps: ReelProps = {
    plan: job.plan,
    aspect: job.aspect,
    cutSrc: job.cutSrc,
  };
  const common = {
    serveUrl,
    puppeteerInstance: browser,
    browserExecutable,
    licenseKey: "free-license" as const,
  };
  // https://www.remotion.dev/docs/renderer/select-composition
  const composition = await selectComposition({
    ...common,
    id: REEL_COMPOSITION_ID,
    inputProps,
  });
  // https://www.remotion.dev/docs/renderer/render-media
  await renderMedia({
    ...common,
    inputProps,
    composition,
    outputLocation: job.output,
    codec: "h264",
    muted: true,
    concurrency: 2,
    frameRange: job.frameRange,
  });
}

process.on("disconnect", () => process.exit());
process.on("message", (job: ReelJob) => {
  void run(job).then(
    () => {
      process.send?.(null, () => {
        if (job.kind === "close") process.exit();
      });
    },
    (err: unknown) =>
      process.send?.(err instanceof Error ? (err.stack ?? err.message) : inspect(err, { depth: 4 })),
  );
});
