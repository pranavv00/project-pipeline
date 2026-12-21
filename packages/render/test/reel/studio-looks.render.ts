import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, expect, it } from "vitest";
import { checkRender } from "@studio/media";
import { renderReel } from "../../src/driver/reel";
import { makeSpeakerClip, spokenPlan } from "./speaker";

const SPEECH =
  "Kya aap bhi har roz time waste karte ho? Ab 80 percent kaam automatic ho jaata hai. Talent nahi chahiye, bas yahi sach hai.";
const dir = mkdtempSync(join(tmpdir(), "studio-looks-"));
const cutFile = join(dir, "cut.mp4");

beforeAll(() => makeSpeakerClip(cutFile, spokenPlan("minimal", SPEECH).cut.cutDurationMs));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it.each(["kinetic", "tape", "chat", "marker"] as const)(
  "renders %s and passes the picture, sound and sync checks",
  async (look) => {
    const plan = spokenPlan(look, SPEECH);
    const file = join(dir, `${look}.mp4`);
    const reel = await renderReel({ plan, cutFile, aspect: "9:16", outDir: join(dir, look) });
    execFileSync("ffmpeg", [
      ...["-v", "error", "-i", reel.file, "-i", cutFile, "-map", "0:v", "-map", "1:a"],
      ...["-c:v", "copy", "-c:a", "aac", "-t", String(reel.frames / 30), file],
    ]);
    const report = await checkRender({ file, cutFile, plan });
    expect(report.passed, JSON.stringify(report.findings)).toBe(true);
  },
);
