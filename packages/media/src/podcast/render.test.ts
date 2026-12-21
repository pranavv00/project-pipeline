import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { probe } from "../ffmpeg";
import { ffmpeg } from "../ffmpeg/run";
import { renderPodcast } from "./render";

let dir: string;
let clip: string;
let out: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "podcast-render-"));
  clip = join(dir, "clip.mp4");
  out = join(dir, "out");
  await mkdir(out);
  await ffmpeg([
    ...["-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=2", "-f", "lavfi", "-i", "sine=d=2"],
    ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", clip],
  ]);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const shots = [
  { view: "wide" as const, startMs: 0, endMs: 1000 },
  { view: 0, startMs: 1000, endMs: 2000 },
];

it("cuts a film when the temporary folder's name holds filter punctuation", async () => {
  const odd = join(dir, "it's [a]:b,c;d");
  await mkdir(odd);
  vi.stubEnv("TMPDIR", odd);
  await renderPodcast(clip, shots, [{ x: 0, y: 0, width: 320, height: 180 }], join(out, "a.mp4"));
  expect(await probe(join(out, "a.mp4"))).toMatchObject({ width: 1920, height: 1080 });
  expect(await readdir(out)).toEqual(["a.mp4"]);
});

it("leaves nothing behind when the cut fails", async () => {
  const tooWide = [{ x: 0, y: 0, width: 9000, height: 180 }];
  await expect(renderPodcast(clip, shots, tooWide, join(out, "a.mp4"))).rejects.toThrow();
  expect(await readdir(out)).toEqual([]);
});
