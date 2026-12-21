import { scorePlanForShort } from "@studio/core/score";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  concatVideos,
  measureLoudness,
  mixNarration,
  muxAudio,
  normalizeLoudness,
  preflight,
  probe,
  ScoreEngine,
} from "../src";
import { ffmpeg, temporary } from "../src/ffmpeg/run";

async function tone(output: string, gain: number) {
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=2",
    "-af",
    "volume=" + gain,
    output,
  ]);
}

it.each([0.04, 6])("normalizes a tone at gain %s", (gain) =>
  temporary(async (dir) => {
    const input = join(dir, "tone.wav");
    const output = join(dir, "normalized.wav");
    await tone(input, gain);
    await normalizeLoudness(input, output);
    expect(Math.abs((await measureLoudness(output)) + 14)).toBeLessThan(1);
  }),
);

async function clip(
  path: string,
  { size = "240x320", codec = "libx264", audio = true, rate = 30 } = {},
) {
  const sound = audio ? ["-f", "lavfi", "-i", "sine=duration=1", "-c:a", "aac"] : [];
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    "color=size=" + size + ":duration=1:rate=" + rate,
    ...sound,
    "-c:v",
    codec,
    ...(path.endsWith(".mp4") ? ["-movflags", "+faststart", "-use_editlist", "0"] : []),
    path,
  ]);
}

it.each([
  [{ codec: "mpeg4" }, /video codec/i],
  [{ size: "320x240" }, /aspect ratio/i],
  [{ audio: false }, /missing audio/i],
] as const)("rejects an unsuitable Short %j", (settings, reason) =>
  temporary(async (dir) => {
    const file = join(dir, "bad.mp4");
    await clip(file, settings);
    const result = await preflight(file, "youtube_shorts");
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(reason);
  }),
);

it("passes a valid Short and reports all tighter limits", () =>
  temporary(async (dir) => {
    const file = join(dir, "good.mp4");
    await clip(file);
    expect(await preflight(file, "youtube_shorts")).toMatchObject({
      ok: true,
      errors: [],
      warnings: [],
    });
    const duration = await preflight(file, "youtube_shorts", { maxDurationMs: 900 });
    expect(duration.errors).toEqual([expect.stringMatching(/duration/i)]);
    const size = await preflight(file, "youtube_shorts", { maxBytes: 10 });
    expect(size.errors).toEqual([expect.stringMatching(/file size/i)]);
    expect((await preflight(file, "youtube_long")).errors.join()).toMatch(/short/i);
  }));

it("reports container, resolution, duration and fps together for Reels", () =>
  temporary(async (dir) => {
    const file = join(dir, "wide.mkv");
    await clip(file, { size: "1922x240", rate: 15 });
    const report = await preflight(file, "instagram_reels");
    for (const reason of ["container", "resolution", "duration", "frame rate"])
      expect(report.errors.join()).toContain(reason);
  }));

it("joins scenes, ducks original music and muxes a fast-start MP4", () =>
  temporary(async (dir) => {
    const scene = join(dir, "scene's picture.mp4");
    const picture = join(dir, "joined.mp4");
    const voice = join(dir, "voice.wav");
    const bed = join(dir, "bed.wav");
    const mix = join(dir, "mix.wav");
    const output = join(dir, "output.mp4");
    await clip(scene, { size: "640x360", audio: false });
    await concatVideos([scene, scene], picture);
    await tone(voice, 1);
    const music = new ScoreEngine();
    expect(music.licence).toBe("made in-house");
    await music.generate(scorePlanForShort([{ startMs: 0 }], 2000), bed);
    expect((await probe(bed)).durationMs).toBe(2000);
    await mixNarration(voice, bed, mix);
    await muxAudio(picture, mix, output);
    const result = await preflight(output, "youtube_long");
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(result.info).toMatchObject({
      videoCodec: "h264",
      audioCodec: "aac",
      container: "mp4",
      fps: 30,
    });
    expect(Math.abs(result.info.durationMs - 2000)).toBeLessThan(100);
  }));

it("accepts a three-second Reel and detects edit lists and a trailing index", () =>
  temporary(async (dir) => {
    const original = join(dir, "input.mp4");
    const ready = join(dir, "ready.mp4");
    await ffmpeg([
      "-f",
      "lavfi",
      "-i",
      "color=size=270x480:duration=3:rate=30",
      "-f",
      "lavfi",
      "-i",
      "sine=duration=3",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      original,
    ]);
    const findings = (await preflight(original, "instagram_reels")).errors.join();
    expect(findings).toMatch(/fast start/);
    expect(findings).toMatch(/edit lists/);
    await muxAudio(original, original, ready);
    expect((await preflight(ready, "instagram_reels")).errors).toEqual([]);
  }));

it("turns full-range scenes from an installed Chrome into ordinary video, white still white", () =>
  temporary(async (dir) => {
    const scene = join(dir, "scene.mp4");
    const joined = join(dir, "joined.mp4");
    const white = "color=white:size=64x64:duration=0.2,scale=out_range=pc,format=yuvj420p";
    await ffmpeg(["-f", "lavfi", "-i", white, "-c:v", "libx264", scene]);
    expect((await probe(scene)).pixelFormat).toBe("yuvj420p");
    await concatVideos([scene, scene], joined);
    expect((await probe(joined)).pixelFormat).toBe("yuv420p");
    const { stderr } = await ffmpeg([
      ...["-i", joined, "-vf", "signalstats,metadata=print:key=lavfi.signalstats.YAVG"],
      ...["-f", "null", "-"],
    ]);
    expect(Number(/YAVG=([\d.]+)/.exec(stderr)![1])).toBeCloseTo(235, -1);
  }));
