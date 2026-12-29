import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { extractMoment, inspectClip, inspectRecording, partsOf } from "../../src/footage";
import { spokenWords } from "../../src/footage/listen";
import { ffmpeg } from "../../src/ffmpeg/run";

const HLG = "setparams=color_trc=arib-std-b67:color_primaries=bt2020:colorspace=bt2020nc";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "recording-"));
  // Eleven minutes, over the limit for one clip, in an iPhone's HDR colours.
  await ffmpeg([
    ...["-v", "error", "-f", "lavfi", "-i", `testsrc2=size=320x180:rate=30:duration=660,${HLG}`],
    ...["-f", "lavfi", "-i", "sine=frequency=220:sample_rate=48000:duration=660"],
    ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p10le"],
    ...["-c:a", "aac", join(dir, "long.mp4")],
  ]);
}, 120_000);
afterAll(() => rm(dir, { recursive: true, force: true }));

it("takes a recording that is too long for a clip, and refuses what it cannot use in words", async () => {
  const long = join(dir, "long.mp4");
  expect(await inspectClip(long)).toMatchObject({ reason: "too_long" });
  expect(await inspectRecording(long)).toEqual({ durationMs: 660_000 });
  expect(await inspectRecording("https://example.com/a.mp4")).toMatchObject({
    reason: "not_a_local_file",
  });
  expect(await inspectRecording(dir)).toMatchObject({ reason: "not_a_local_file" });
  await writeFile(join(dir, "list.mp4"), "#EXTM3U\nfile:///etc/passwd");
  expect(await inspectRecording(join(dir, "list.mp4"))).toMatchObject({ reason: "unreadable" });
  await ffmpeg(["-v", "error", "-i", long, "-t", "30", "-c", "copy", join(dir, "short.mp4")]);
  expect(await inspectRecording(join(dir, "short.mp4"))).toMatchObject({ reason: "too_short" });
  await ffmpeg(["-v", "error", "-i", long, "-an", "-c", "copy", join(dir, "mute.mp4")]);
  expect(await inspectRecording(join(dir, "mute.mp4"))).toMatchObject({ reason: "no_audio" });
});

it("cuts out a stretch that the clip editor takes, with its length and its HDR colours", async () => {
  const out = join(dir, "moment.mp4");
  await extractMoment(join(dir, "long.mp4"), { sourceStartMs: 601_234, sourceEndMs: 621_234 }, out);
  const probe = await inspectClip(out);
  if ("reason" in probe) throw new Error(probe.detail);
  expect(Math.abs(probe.durationMs - 20_000)).toBeLessThan(80);
  expect(probe).toMatchObject({ transfer: "hlg", bitDepth: 10 });
});

it("splits a recording in its silences, into parts the recogniser can hear at once", () => {
  const quiet = Array.from({ length: 1200 }, (_, i) => ({
    sourceStartMs: i * 9000 + 5000,
    sourceEndMs: i * 9000 + 5000 + (i % 3 ? 300 : 900),
  }));
  const parts = partsOf(3 * 3_600_000, quiet);
  expect(parts[0]!.sourceStartMs).toBe(0);
  expect(parts.at(-1)!.sourceEndMs).toBe(3 * 3_600_000);
  parts.forEach((part, i) => {
    expect(part.sourceEndMs - part.sourceStartMs).toBeLessThanOrEqual(30_000);
    if (i) expect(part.sourceStartMs).toBe(parts[i - 1]!.sourceEndMs);
    if (i)
      expect(
        quiet.some(
          (q) => q.sourceStartMs < part.sourceStartMs && q.sourceEndMs > part.sourceStartMs,
        ),
      ).toBe(true);
  });
  // Someone who never pauses is still heard.
  expect(partsOf(100_000, []).every((p) => p.sourceEndMs - p.sourceStartMs <= 30_000)).toBe(true);
});

const answer = (words: [string, number, number][]) =>
  JSON.stringify({
    transcription: words.map(([text, from, to]) => ({
      ...{ offsets: { from, to }, text: " " + text, tokens: [{ text: " " + text, p: 0.9 }] },
    })),
  });
const part = { sourceStartMs: 60_000, sourceEndMs: 80_000 };

it("keeps the words Whisper gives no length, in order and inside the part", () => {
  const words = spokenWords(
    answer([
      ...([
        ["Why", 0, 0],
        ["do", 0, 0],
        ["people", 10, 400],
        ["quit?", 400, 900],
      ] as [string, number, number][]),
      ["[MUSIC]", 900, 5000],
      ["Right.", 19_990, 24_000],
    ]),
    part,
    "en",
  );
  expect(words.map((w) => w.heard)).toEqual(["Why", "do", "people", "quit?", "Right."]);
  words.forEach((w, i) => {
    expect(w.sourceEndMs).toBeGreaterThan(w.sourceStartMs);
    expect(w.sourceStartMs).toBeGreaterThanOrEqual(words[i - 1]?.sourceEndMs ?? 60_000);
    expect(w.sourceEndMs).toBeLessThanOrEqual(80_000);
  });
});

it("hears nothing in a repeated phrase or in the text Whisper was given", () => {
  const spaced = (text: string) =>
    answer(text.split(" ").map((w, i) => [w, i * 300, i * 300 + 280] as [string, number, number]));
  expect(spokenWords(spaced("thank you ".repeat(8).trim()), part, "en")).toEqual([]);
  expect(spokenWords(spaced("Let us begin."), part, "en")).toEqual([]);
  expect(spokenWords(answer([]), part, "en")).toEqual([]);
});
