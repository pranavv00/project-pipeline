import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { checkRender } from "@studio/media";
import { renderReel } from "../../src/driver/reel";
import { yellowPlan } from "./yellow-fixture";

it("renders moving yellow pages and passes picture, sound and sync checks", async () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-yellow-"));
  try {
    const cutFile = join(dir, "cut.mp4");
    const file = join(dir, "final.mp4");
    const plan = yellowPlan();
    // A varying envelope gives the sync checker distinct landmarks across all three windows.
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=540x960:r=30:d=8",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc=sin(2*PI*360*t)*(0.5+0.25*sin(12*t)+0.2*sin(17*t)):s=48000:d=8",
      "-af",
      "aformat=channel_layouts=stereo,loudnorm=I=-14:TP=-2:LRA=7",
      "-ar",
      "48000",
      "-c:a",
      "aac",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      cutFile,
    ]);
    const reel = await renderReel({ plan, cutFile, aspect: "9:16", outDir: dir });
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-i",
      reel.file,
      "-i",
      cutFile,
      "-map",
      "0:v",
      "-map",
      "1:a",
      "-c",
      "copy",
      file,
    ]);
    const report = await checkRender({ file, cutFile, plan });
    expect(report.passed, JSON.stringify(report.findings)).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
