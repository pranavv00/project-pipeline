/**
 * Renders footage looks over a drawn speaker, runs the plan and finished-file
 * checks, and tiles frames into one contact sheet per look. Usage:
 *   node --import tsx packages/render/scripts/reel-sheet.ts <outDir> [look ...]
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkPlan, LookId } from "@studio/core";
import { checkRender } from "@studio/media";
import { renderReel } from "../src/driver/reel";
import { IMPLEMENTED_REEL_LOOKS } from "../src/reel";
import { makeSpeakerClip, spokenPlan } from "../test/reel/speaker";

const [out, ...names] = process.argv.slice(2);
if (!out) throw new Error("usage: reel-sheet.ts <outDir> [look ...]");
const outDir = resolve(out);
mkdirSync(outDir, { recursive: true });
const looks = names.length ? names.map((n) => LookId.parse(n)) : IMPLEMENTED_REEL_LOOKS;
const cutFile = join(outDir, "speaker.mp4");
if (!existsSync(cutFile)) makeSpeakerClip(cutFile, spokenPlan("minimal").cut.cutDurationMs);

for (const look of looks) {
  const plan = spokenPlan(look);
  const report = checkPlan(plan);
  const reel = await renderReel({ plan, cutFile, aspect: "9:16", outDir: join(outDir, look) });
  const file = join(outDir, `${look}.mp4`);
  execFileSync("ffmpeg", [
    ...["-v", "error", "-y", "-i", reel.file, "-i", cutFile, "-map", "0:v", "-map", "1:a"],
    ...["-c:v", "copy", "-c:a", "aac", "-t", String(reel.frames / 30), file],
  ]);
  const render = await checkRender({ file, cutFile, plan });
  const sheet = join(outDir, `${look}.jpg`);
  const every = Math.floor(reel.frames / 18);
  execFileSync("ffmpeg", [
    ...["-v", "error", "-y", "-i", file, "-vf"],
    `select=not(mod(n\\,${every})),scale=300:-1,tile=6x3:padding=6`,
    ...["-frames:v", "1", "-q:v", "3", sheet],
  ]);
  const findings = [...report.findings, ...render.findings].map((f) => `${f.rule}: ${f.reason}`);
  console.log(`${look}: ${findings.length ? findings.join("; ") : "checks passed"} -> ${sheet}`);
}
