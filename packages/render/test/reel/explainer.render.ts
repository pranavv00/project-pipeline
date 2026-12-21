import { join } from "node:path";
import { it, expect } from "vitest";
import { checkRender } from "@studio/media";
import { ffmpeg, temporary } from "@studio/media/ffmpeg";
import { renderReel } from "../../src/driver/reel";
import { explainerPlan } from "./explainer-plan";

it("renders the split panel over a moving cut with matching audio and passes checkRender", async () => {
  await temporary(async (dir) => {
    const plan = explainerPlan();
    const cutFile = join(dir, "cut.mp4");
    const file = join(dir, "mixed.mp4");
    // Modulate the tone so the sync check can correlate a non-silent envelope.
    await ffmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=540x960:r=30:d=8",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc=(0.28+0.14*sin(31*t)+0.05*sin(7*t))*sin(2764*t):s=48000:d=8",
      "-af",
      "pan=stereo|c0=c0|c1=c0,loudnorm=I=-14:TP=-2:LRA=7",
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
    const reel = await renderReel({
      plan,
      cutFile,
      aspect: "9:16",
      outDir: join(dir, "reel"),
      cacheDir: join(dir, "cache"),
    });
    await ffmpeg([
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
    const report = await checkRender({ file, plan, cutFile });
    expect(report.passed, JSON.stringify(report.findings)).toBe(true);
  });
});
