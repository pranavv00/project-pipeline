import { it, expect } from "vitest";
import { join } from "node:path";
import { readFile, writeFile, stat, link } from "node:fs/promises";
import { ClipProbe, NormalisedClip, CutList, FramingTrack, IntakeRefusal } from "@studio/core";
import { ffmpeg, temporary, run } from "../../src/ffmpeg/run";
import { inspectBoxes } from "../../src/ffmpeg/boxes";
import {
  inspectClip,
  normaliseClip,
  detectSilences,
  planCut,
  renderCut,
  verifyCut,
  frameSpeaker,
  probe,
} from "../../src";

const tone = "sine=frequency=880:r=48000";
const video = "testsrc2=s=160x90:r=30";
async function make(
  dir: string,
  options: string[] = [],
  audio = tone,
  picture = video,
  duration = 4,
) {
  const file = join(dir, "test.mp4");
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    picture,
    "-f",
    "lavfi",
    "-i",
    audio,
    "-t",
    String(duration),
    "-c:v",
    "libx264",
    "-threads",
    "2",
    "-c:a",
    "aac",
    ...options,
    file,
  ]);
  return file;
}
const interval = (sourceStartMs: number, sourceEndMs: number) => ({ sourceStartMs, sourceEndMs });
it("refuses paths, damaged files, missing streams, unknown codecs and bad lengths", () =>
  temporary(async (dir) => {
    async function refuse(file: string, reason: string) {
      expect(IntakeRefusal.parse(await inspectClip(file)).reason).toBe(reason);
    }
    await refuse("https://example.invalid/movie", "not_a_local_file");
    await refuse(dir, "not_a_local_file");
    const file = join(dir, "test.mp4");
    await writeFile(file, "broken");
    await refuse(file, "unreadable");
    await refuse(await make(dir, ["-an"]), "no_audio");
    await refuse(await make(dir, ["-vn"]), "no_video");
    await refuse(await make(dir, [], tone, video, 2), "too_short");
    await refuse(
      await make(dir, ["-b:a", "8k"], "anullsrc=r=8000:cl=mono", "color=s=16x16:r=1", 601),
      "too_long",
    );
    const bytes = await readFile(await make(dir));
    const index = bytes.lastIndexOf("avc1");
    expect(index).toBeGreaterThan(0);
    bytes.write("zzzz", index);
    await writeFile(file, bytes);
    await refuse(file, "unsupported");
  }));
it("refuses silence and less than a second of sound", () =>
  temporary(async (dir) => {
    for (const audio of ["anullsrc", tone + ",volume='lt(t,0.6)':eval=frame"]) {
      expect(await detectSilences(await make(dir, [], audio))).toMatchObject({
        reason: "no_speech",
      });
    }
  }));
it.runIf(process.platform === "darwin")("accepts macOS speech", () =>
  temporary(async (dir) => {
    const file = join(dir, "voice.aiff");
    await run("say", [
      "-o",
      file,
      "This recording contains several seconds of spoken words for our editing test.",
    ]);
    expect(Array.isArray(await detectSilences(file))).toBe(true);
  }),
);
it.each(["rotation", "vfr", "hlg", "pq"])("conforms %s", (kind) =>
  temporary(async (dir) => {
    let file: string;
    if (kind === "rotation") {
      const src = await make(dir);
      file = join(dir, "rotated.mp4");
      await ffmpeg(["-display_rotation", "90", "-i", src, "-c", "copy", file]);
    } else if (kind === "vfr")
      file = await make(dir, ["-vf", "select='if(lt(t,2),1,not(mod(n,2)))'", "-fps_mode", "vfr"]);
    else
      file = await make(dir, [
        "-vf",
        "format=yuv420p10le,setparams=color_primaries=bt2020:colorspace=bt2020nc:color_trc=" +
          (kind === "hlg" ? "arib-std-b67" : "smpte2084"),
      ]);
    const p = ClipProbe.parse(await inspectClip(file));
    if (kind === "rotation") expect(p).toMatchObject({ rotation: 90, width: 90, height: 160 });
    else if (kind === "vfr") expect(p.frameRate.variable).toBe(true);
    else expect(p).toMatchObject({ bitDepth: 10, transfer: kind });
    const n = NormalisedClip.parse(await normaliseClip(file, p, dir));
    expect(Math.abs(n.durationMs - p.durationMs)).toBeLessThanOrEqual(100);
    expect(await inspectClip(n.storageKey)).toMatchObject({
      videoCodec: "h264",
      audioCodec: "aac",
      pixelFormat: "yuv420p",
      bitDepth: 8,
      rotation: 0,
      width: p.width,
      height: p.height,
      transfer: "sdr",
      frameRate: { average: 30, variable: false },
      audio: { channels: 2, sampleRate: 48000 },
    });
    expect((await inspectBoxes(n.storageKey, (await stat(n.storageKey)).size)).fastStart).toBe(
      true,
    );
    const { stdout } = await run("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=color_space,color_transfer,color_primaries",
      "-of",
      "csv=p=0",
      n.storageKey,
    ]);
    expect(stdout).toContain("bt709,bt709,bt709");
  }),
);
it("tiles overlapping decisions, keeping padding and recording slivers", () => {
  const input = { sourceDurationMs: 5000, sourceSha256: "a".repeat(64) };
  const list = CutList.parse(
    planCut({
      ...input,
      silences: [interval(1000, 2000), interval(3000, 3800)],
      operatorDrops: [interval(2000, 2200), interval(3100, 3400)],
    }),
  );
  expect(list.kept).toEqual([
    { ...interval(0, 1120), cutStartMs: 0 },
    { ...interval(2200, 3100), cutStartMs: 1120 },
    { ...interval(3680, 5000), cutStartMs: 2020 },
  ]);
  expect(list.removed).toEqual([
    { ...interval(1120, 1880), why: "silence" },
    { ...interval(1880, 2000), why: "short_fragment" },
    { ...interval(2000, 2200), why: "operator_drop" },
    { ...interval(3100, 3400), why: "operator_drop" },
    { ...interval(3400, 3680), why: "silence" },
  ]);
  expect(planCut({ ...input, silences: [interval(0, 5000)] })).toMatchObject({
    reason: "no_speech",
  });
  expect(planCut({ ...input, silences: [], operatorDrops: [interval(0, 5000)] })).toMatchObject({
    reason: "no_speech",
  });
});
it("matches every decoded frame of the beeps and rejects a shifted edit of identical length", () =>
  temporary(async (dir) => {
    const file = await make(dir, [], tone + ",volume='lt(mod(t,1),0.38)':eval=frame", video, 6);
    const n = await normaliseClip(file, ClipProbe.parse(await inspectClip(file)), dir);
    const silences = await detectSilences(n.storageKey);
    if (!Array.isArray(silences)) throw Error(silences.detail);
    const input = { sourceSha256: n.sha256, sourceDurationMs: n.durationMs, silences };
    const list = CutList.parse(planCut(input));
    expect(list.kept).toHaveLength(6);
    const verified = await renderCut(n.storageKey, list, dir);
    CutList.parse({ ...list, verified });
    expect(verified.maxJoinErrorMs).toBeLessThanOrEqual(17);
    const out = join(dir, "cut.mp4");
    expect((await probe(out)).durationMs).toBe(verified.outputDurationMs);
    const wrong = CutList.parse(
      planCut({
        ...input,
        silences: silences.map((r, i) =>
          i ? r : interval(r.sourceStartMs + 150, r.sourceEndMs + 150),
        ),
      }),
    );
    expect(wrong.cutDurationMs).toBe(list.cutDurationMs);
    await expect(verifyCut(n.storageKey, wrong, out)).rejects.toThrow("differs from source frame");
  }));
it("follows a moving square and holds centre on still frames", () =>
  temporary(async (dir) => {
    const base = "color=black:s=320x180:r=30";
    const file = await make(
      dir,
      [],
      tone,
      base + "[in];color=white:s=30x30:r=30[box];[in][box]overlay=x=20+60*t:y=70",
    );
    const track = FramingTrack.parse(await frameSpeaker(file, "9:16"));
    expect(track.detector).toBe("motion");
    expect(track.keys[0]!.crop.left).toBeLessThan(0.1);
    expect(track.keys.at(-1)!.crop.left).toBeGreaterThan(0.5);
    expect((await frameSpeaker(file, "16:9")).keys).toHaveLength(1);
    const still = await frameSpeaker(await make(dir, [], tone, base), "9:16");
    expect(still.detector).toBe("centre");
    expect(still.keys).toHaveLength(1);
  }));
it("renders 200 joins without opening one input per range", () =>
  temporary(async (dir) => {
    const file = await make(dir, [], tone, "testsrc2=s=48x32:r=30", 81);
    const n = await normaliseClip(file, ClipProbe.parse(await inspectClip(file)), dir);
    const list = CutList.parse(
      planCut({
        silences: [],
        sourceDurationMs: n.durationMs,
        sourceSha256: n.sha256,
        operatorDrops: Array.from({ length: 200 }, (_, i) =>
          interval(i * 400 + 270, i * 400 + 373),
        ),
      }),
    );
    expect(list.kept).toHaveLength(201);
    expect((await renderCut(n.storageKey, list, dir)).maxJoinErrorMs).toBeLessThanOrEqual(17);
  }));
it("holds the more active of two stationary faces at lower confidence", () =>
  temporary(async (dir) => {
    const face = (x: number) =>
      "drawbox=x=" +
      x +
      ":y=36:w=50:h=66:c=0xD99775:t=fill," +
      [10, 32].map((dx) => "drawbox=x=" + (x + dx) + ":y=56:w=8:h=7:c=black:t=fill").join(",");
    const picture =
      "color=black:s=320x180:r=30," +
      face(40) +
      "," +
      face(230) +
      ",drawbox=x=243:y=79:w=24:h=12:c=black:t=fill:enable='lt(mod(t,0.4),0.2)'";
    const track = await frameSpeaker(await make(dir, [], tone, picture), "9:16");
    expect(track.detector).toBe("face");
    expect(track.confidence).toBeLessThan(0.5);
    expect(track.keys).toHaveLength(1);
    expect(track.keys[0]!.crop.left).toBeGreaterThan(0.5);
    expect(track.keys[0]!.face).not.toBeNull();
  }));

it("protects the original when an output path aliases it", () =>
  temporary(async (dir) => {
    const file = await make(dir);
    const original = await readFile(file);
    await link(file, join(dir, "normalised.mp4"));
    const p = ClipProbe.parse(await inspectClip(file));
    await expect(normaliseClip(file, p, dir)).rejects.toThrow("separate from the source");
    expect((await readFile(file)).equals(original)).toBe(true);
  }));
