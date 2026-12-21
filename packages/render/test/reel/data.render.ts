import { join } from "node:path";
import { expect, it } from "vitest";
import { checkRender } from "@studio/media";
import { ffmpeg, temporary } from "@studio/media/ffmpeg";
import { renderReel } from "../../src/driver/reel";
import { dataPlan } from "./data-fixture";

it("passes checkRender with a static source and a pulsed voice track", async () => {
  await temporary(async (dir) => {
    const plan = dataPlan();
    const cutFile = join(dir, "cut.mp4");
    const file = join(dir, "final.mp4");
    // A still source makes the look itself responsible for clearing freeze detection.
    await ffmpeg([
      "-f",
      "lavfi",
      "-i",
      "color=c=0x84513e:s=540x960:r=30:d=8",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc=0.37*sin(2*PI*330*t)*(0.55+0.45*sin(2*PI*3.1*t)*cos(2*PI*1.3*t)):s=48000:c=stereo:d=8",
      "-af",
      "loudnorm=I=-14:TP=-3:LRA=11",
      "-ar",
      "48000",
      "-c:a",
      "aac",
      "-c:v",
      "libx264",
      cutFile,
    ]);
    const reel = await renderReel({ plan, cutFile, aspect: "9:16", outDir: join(dir, "render") });
    await ffmpeg([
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
