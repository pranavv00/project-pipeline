import { expect, it, vi } from "vitest";
import { normalizeLoudness, preflight, probe, type MediaInfo } from "../src";
import { ffmpeg } from "../src/ffmpeg/run";

// Simulate only the process and file boundaries. Even a 12-hour clip costs no disk space.
vi.mock("../src/ffmpeg/probe", () => ({ probe: vi.fn() }));
vi.mock("../src/ffmpeg/boxes", () => ({
  inspectBoxes: () => ({ fastStart: true, editList: false }),
}));
vi.mock("../src/ffmpeg/run", () => ({ ffmpeg: vi.fn() }));

const clip: MediaInfo = {
  container: "mp4",
  videoCodec: "h264",
  audioCodec: "aac",
  width: 540,
  height: 960,
  aspectRatio: 9 / 16,
  fps: 30,
  sampleRate: 48000,
  channels: 2,
  videoBitrate: 1000000,
  audioBitrate: 128000,
  pixelFormat: "yuv420p",
  fieldOrder: "progressive",
  durationMs: 4000,
  sizeBytes: 100000,
};

it.each([
  ["instagram_reels", "videoCodec", "mpeg4", /video codec/i],
  ["instagram_reels", "audioCodec", "mp3", /audio codec/i],
  ["youtube_shorts", "audioCodec", "mp3", /audio codec/i],
  ["youtube_long", "audioCodec", "mp3", /audio codec/i],
] as const)("rejects incompatible %s %s", async (destination, field, codec, error) => {
  const aspectRatio = destination === "youtube_long" ? 16 / 9 : 9 / 16;
  vi.mocked(probe).mockResolvedValueOnce({ ...clip, aspectRatio, [field]: codec });
  expect((await preflight("clip.mp4", destination)).errors).toEqual([expect.stringMatching(error)]);
});

it.each([
  ["youtube_long", false, 900000],
  ["youtube_long", true, 43200000],
  ["youtube_shorts", false, 180000],
  ["youtube_shorts", true, 180000],
  ["instagram_reels", false, 900000],
] as const)("enforces %s duration with verified=%s", async (destination, verified, maximum) => {
  const aspectRatio = destination === "youtube_long" ? 16 / 9 : 9 / 16;
  for (const maxDurationMs of [3500, maximum + 1000]) {
    const limit = Math.min(maximum, maxDurationMs);
    const check = (durationMs: number) => {
      vi.mocked(probe).mockResolvedValueOnce({ ...clip, aspectRatio, durationMs });
      return preflight("clip.mp4", destination, { verified, maxDurationMs });
    };
    expect((await check(limit)).ok).toBe(true);
    expect((await check(limit + 1)).errors).toEqual([expect.stringMatching(/duration exceeds/i)]);
  }
});

it.each([50000, 400000000])(
  "enforces the Reels size ceiling with maxBytes=%i",
  async (maxBytes) => {
    const limit = Math.min(300000000, maxBytes);
    const check = (sizeBytes: number) => {
      vi.mocked(probe).mockResolvedValueOnce({ ...clip, sizeBytes });
      return preflight("clip.mp4", "instagram_reels", { maxBytes });
    };
    expect((await check(limit)).ok).toBe(true);
    expect((await check(limit + 1)).errors).toEqual([expect.stringMatching(/size exceeds/i)]);
  },
);

it("passes the signed first-pass loudness offset into the second pass", async () => {
  const stats = {
    input_i: "-24",
    input_tp: "-6",
    input_lra: "8",
    input_thresh: "-35",
    target_offset: "-2.37",
  };
  const run = vi.mocked(ffmpeg);
  run.mockResolvedValueOnce({ stdout: "", stderr: JSON.stringify(stats) });
  await normalizeLoudness("input.wav", "output.wav");
  const args = run.mock.calls[1]![0];
  expect(args[args.indexOf("-af") + 1]?.split(":")).toContain("offset=-2.37");
});
