// node --import tsx packages/media/test/footage/live.ts <clip> <outDir>
// Runs intake, normalising, silence detection, the cut, verification and framing on one
// local clip read in place, and prints the numbers the k1 report asks for.
import { mkdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  detectSilences,
  frameSpeaker,
  inspectClip,
  normaliseClip,
  planCut,
  renderCut,
} from "../../src/footage";

const [clip, out] = process.argv.slice(2);
if (!clip || !out) throw new Error("usage: live.ts <clip> <outDir>");
const dir = resolve(out);
await mkdir(dir, { recursive: true });
const seconds = (ms: number) => (ms / 1000).toFixed(2);

const probe = await inspectClip(resolve(clip));
if ("reason" in probe) throw new Error(`refused: ${probe.reason}: ${probe.detail}`);
console.log("probe", JSON.stringify(probe));

let started = Date.now();
const normalised = await normaliseClip(resolve(clip), probe, dir);
console.log("normalised", JSON.stringify(normalised), `in ${seconds(Date.now() - started)} s`);

const silences = await detectSilences(normalised.storageKey);
if (!Array.isArray(silences)) throw new Error(`refused: ${silences.reason}: ${silences.detail}`);
const list = planCut({
  sourceDurationMs: normalised.durationMs,
  sourceSha256: normalised.sha256,
  silences,
});
if ("reason" in list) throw new Error(`refused: ${list.reason}: ${list.detail}`);

started = Date.now();
const verified = await renderCut(normalised.storageKey, list, dir);
const cutBytes = (await stat(join(dir, "cut.mp4"))).size;
console.log(`cut rendered and verified in ${seconds(Date.now() - started)} s`);
console.log(
  `kept ${seconds(list.cutDurationMs)} s, removed ${seconds(list.sourceDurationMs - list.cutDurationMs)} s, joins ${list.kept.length - 1}`,
);
for (const why of ["silence", "short_fragment", "operator_drop"] as const) {
  const ranges = list.removed.filter((r) => r.why === why);
  const ms = ranges.reduce((sum, r) => sum + r.sourceEndMs - r.sourceStartMs, 0);
  console.log(`  removed as ${why}: ${ranges.length} ranges, ${seconds(ms)} s`);
}
console.log("verified", JSON.stringify(verified));
console.log(`cut file ${(cutBytes / 1e6).toFixed(1)} MB, ${((cutBytes * 8) / (list.cutDurationMs / 1000) / 1e6).toFixed(1)} Mbit/s`);

const framing = [];
for (const aspect of ["9:16", "16:9"] as const) {
  const track = await frameSpeaker(normalised.storageKey, aspect);
  framing.push(track);
  console.log(
    `framing ${aspect}: detector ${track.detector}, confidence ${track.confidence.toFixed(2)}, keys ${track.keys.length}, face found in ${track.keys.filter((k) => k.face).length}`,
  );
}
await writeFile(join(dir, "k1-run.json"), JSON.stringify({ probe, normalised, list: { ...list, verified }, framing }, null, 2));
