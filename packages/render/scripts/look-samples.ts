// Renders the samples on the dashboard's Styles screen: one short edit in every look, all of the
// same speech by the same drawn speaker, so what differs between two tiles is the look alone.
//   pnpm --filter @studio/render look-samples [look...]
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOOKS, LookId } from "@studio/core";
import { renderReel } from "../src/driver/reel";
import { makeSpeakerClip, spokenPlan } from "../test/reel/speaker";

const SPEECH =
  "Kya aap bhi har roz time waste karte ho? Ab 80 percent kaam automatic ho jaata hai. " +
  "Pehle silence kaato, phir captions lagao, phir proof dikhao. Bas yahi sach hai.";
const out = fileURLToPath(new URL("../../../apps/dashboard/public/looks/", import.meta.url));

const asked = process.argv.slice(2).map((id) => LookId.parse(id));
const looks = asked.length ? asked : (Object.keys(LOOKS) as LookId[]);
const work = mkdtempSync(join(tmpdir(), "studio-look-samples-"));
const cutFile = join(work, "cut.mp4");
mkdirSync(out, { recursive: true });
try {
  makeSpeakerClip(cutFile, spokenPlan("minimal", SPEECH).cut.cutDurationMs);
  for (const look of looks) {
    const plan = spokenPlan(look, SPEECH);
    const { file } = await renderReel({ plan, cutFile, aspect: "9:16", outDir: join(work, look) });
    const mp4 = join(out, look + ".mp4");
    // Small and silent: a tile is about 220 points wide.
    execFileSync("ffmpeg", [
      ...["-v", "error", "-y", "-i", file, "-an", "-vf", "scale=432:-2:flags=lanczos"],
      ...["-c:v", "libx264", "-preset", "veryslow", "-crf", "29", "-pix_fmt", "yuv420p"],
      ...["-map_metadata", "-1", "-movflags", "+faststart", mp4],
    ]);
    // The still shown before it plays: a settled moment with the look's own type on screen.
    execFileSync("ffmpeg", [
      ...["-v", "error", "-y", "-ss", "3.9", "-i", mp4, "-frames:v", "1"],
      ...["-q:v", "5", join(out, look + ".jpg")],
    ]);
    console.log(look, Math.round(statSync(mp4).size / 1024) + " kB");
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(0);
