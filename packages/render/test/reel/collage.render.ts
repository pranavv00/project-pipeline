import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkRender } from "@studio/media";
import { renderReel } from "../../src/driver/reel";
import { collagePlan } from "./collage-fixture";

it("passes render QA for the paper collage over a synthetic cut", async () => {
  const work = mkdtempSync(join(tmpdir(), "studio-collage-"));
  try {
    const plan = collagePlan();
    plan.camera = [];
    const cutFile = join(work, "cut.mp4");
    const file = join(work, "mixed.mp4");
    // A still plate isolates the paper motion. The varying audio envelope lets
    // checkRender measure sync at all three positions.
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=0x6d8ca0:size=1080x1920:rate=30:duration=8",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc=sin(2*PI*330*t)*(0.6+0.3*sin(2*PI*3.1*t)+0.1*cos(2*PI*1.3*t)):s=48000:d=8",
      "-af",
      "loudnorm=I=-14:TP=-3:LRA=11",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-c:a",
      "aac",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      cutFile,
    ]);
    const visual = await renderReel({
      plan,
      cutFile,
      aspect: "9:16",
      outDir: join(work, "render"),
    });
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-i",
      visual.file,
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
    const report = await checkRender({ file, plan, cutFile });
    expect(report.passed, JSON.stringify(report.findings)).toBe(true);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
