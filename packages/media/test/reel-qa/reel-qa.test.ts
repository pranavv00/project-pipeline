import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CRAFT_RULES, CraftReport, EditPlan } from "@studio/core";
import { ffmpeg, run, temporary } from "../../src/ffmpeg/run";
import { checkRender, checkRenderFile, contactSheet } from "../../src/reel-qa";
import { mixLimits } from "../../src/sfx";

/** Minimal valid EditPlan whose cut duration matches a 4 s test reel. */
function testPlan(durationMs = 4000): EditPlan {
  return EditPlan.parse({
    schemaVersion: 1,
    clipSha256: "a".repeat(64),
    cut: {
      schemaVersion: 1,
      sourceSha256: "b".repeat(64),
      sourceDurationMs: durationMs,
      cutDurationMs: durationMs,
      settings: {
        silenceThresholdDb: -32,
        minSilenceMs: 450,
        padMs: 120,
        minKeepMs: 250,
        joinFadeMs: 10,
      },
      kept: [{ sourceStartMs: 0, sourceEndMs: durationMs, cutStartMs: 0 }],
      removed: [],
      verified: null,
    },
    transcript: {
      schemaVersion: 1,
      engine: { name: "fake", model: "fixture", modelSha256: null },
      language: "en",
      cutDurationMs: durationMs,
      words: [
        {
          heard: "hello",
          roman: "hello",
          language: "en",
          sourceStartMs: 0,
          sourceEndMs: 1000,
          cutStartMs: 0,
          cutEndMs: 1000,
          confidence: 0.9,
        },
        {
          heard: "world",
          roman: "world",
          language: "en",
          sourceStartMs: 1000,
          sourceEndMs: 2000,
          cutStartMs: 1000,
          cutEndMs: 2000,
          confidence: 0.9,
        },
      ],
      gaps: [],
    },
    aspects: ["9:16"],
    framing: [
      {
        schemaVersion: 1,
        aspect: "9:16",
        detector: "face",
        confidence: 0.9,
        sourceWidth: 1080,
        sourceHeight: 1920,
        keys: [
          {
            sourceMs: 0,
            crop: { left: 0, top: 0, right: 1, bottom: 1 },
            face: { left: 0.3, top: 0.2, right: 0.7, bottom: 0.5 },
          },
        ],
      },
    ],
    beats: [{ id: "B1", words: { first: 0, last: 1 }, kinds: ["statement"], emphasis: 0 }],
    hook: {
      candidates: [
        {
          sourceStartMs: 0,
          sourceEndMs: 1000,
          firstWords: "hello world",
          scores: { strength: 0.7, standalone: 0.7, payoff: 0.7, delivery: 0.7 },
          total: 0.7,
          reasons: ["test fixture"],
        },
      ],
      chosen: 0,
      title: null,
      firstCutMs: 1500,
    },
    look: { id: "minimal", how: "operator", rule: "operator", reason: "test fixture" },
    captions: {
      mode: "phrase",
      groups: [{ words: { first: 0, last: 1 }, startMs: 0, endMs: durationMs }],
    },
    cutaways: [],
    camera: [],
    sounds: [],
    decisions: [{ stage: "look", subject: "look", choice: "minimal", reason: "test fixture" }],
  });
}

/**
 * Generate a 4 s speech-like pulsed tone normalized to -14 LUFS so envelopes
 * cross-correlate sharply while true peak remains below -1 dBFS even at +3 dB.
 */
async function generateModulatedAudio(output: string, durationSec = 4, extraAf?: string) {
  const pulse =
    `aevalsrc='0.28*sin(2*PI*330*t)*(0.5+0.5*sin(2*PI*3.1*t))*(0.5+0.5*cos(2*PI*1.3*t))'` +
    `:s=48000:c=stereo:d=${durationSec}`;
  const raw = output + ".raw.wav";
  await ffmpeg(["-f", "lavfi", "-i", pulse, "-c:a", "pcm_s16le", raw]);
  const { stderr } = await ffmpeg([
    "-i",
    raw,
    "-af",
    "loudnorm=I=-14:TP=-4.5:LRA=11:print_format=json",
    "-f",
    "null",
    "-",
  ]);
  const json = stderr.match(/\{\s*"input_i"[^}]*\}/)?.[0];
  if (!json) throw new Error("loudnorm failed to measure test tone");
  const stats = JSON.parse(json) as Record<string, string>;
  const norm =
    `loudnorm=I=-14:TP=-4.5:LRA=11:linear=true` +
    `:measured_I=${stats.input_i}:measured_TP=${stats.input_tp}` +
    `:measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}` +
    `:offset=${stats.target_offset}`;
  await ffmpeg([
    "-i",
    raw,
    "-af",
    extraAf ? `${norm},${extraAf}` : norm,
    "-ar",
    "48000",
    "-ac",
    "2",
    "-c:a",
    "pcm_s16le",
    output,
  ]);
}

async function generateBaseReel(
  file: string,
  audioPath: string,
  options: {
    durationSec?: number;
    vf?: string;
    audioDurationSec?: number;
    vfr?: boolean;
    size?: string;
    sampleRate?: number;
    editList?: boolean;
  } = {},
) {
  const durationSec = options.durationSec ?? 4;
  const vf = options.vf ?? "format=yuv420p";
  const size = options.size ?? "1080x1920";
  const sampleRate = options.sampleRate ?? 48000;
  const editList = options.editList ?? true;
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    `testsrc2=size=${size}:rate=30:duration=${durationSec}`,
    ...(options.audioDurationSec ? ["-t", String(options.audioDurationSec)] : []),
    "-i",
    audioPath,
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-vf",
    vf,
    ...(options.vfr ? ["-fps_mode", "vfr", "-r", "30"] : ["-fps_mode", "cfr", "-r", "30"]),
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    "28",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-ar",
    String(sampleRate),
    "-ac",
    "2",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    ...(editList ? ["-use_editlist", "0"] : []),
    file,
  ]);
}

describe("reel-qa render checks", () => {
  it(
    "passes a conforming 9:16 reel and isolates every single-rule failure",
    () =>
      temporary(async (dir) => {
        const plan = testPlan(4000);
        const cutAudio = join(dir, "cut.wav");
        const good = join(dir, "good.mp4");
        const vfr = join(dir, "vfr.mp4");
        const shortAudio = join(dir, "short-audio.mp4");
        const black = join(dir, "black.mp4");
        const loud = join(dir, "loud.mp4");
        const loudAudio = join(dir, "loud.wav");
        const shifted = join(dir, "shifted.mp4");
        const shiftedAudio = join(dir, "shifted.wav");

        await generateModulatedAudio(cutAudio, 4);
        await generateBaseReel(good, cutAudio);

        const goodReport = await checkRender({ file: good, plan, cutFile: cutAudio });
        expect(CraftReport.safeParse(goodReport).success).toBe(true);
        expect(goodReport.findings).toEqual([]);
        expect(goodReport.passed).toBe(true);

        // Variable frame rate: drop 4 consecutive frames inside the 4 s clip with vfr mode.
        await ffmpeg([
          "-f",
          "lavfi",
          "-i",
          "testsrc2=size=1080x1920:rate=30:duration=4",
          "-i",
          cutAudio,
          "-map",
          "0:v:0",
          "-map",
          "1:a:0",
          "-vf",
          "select='not(between(n\\,40\\,43))',format=yuv420p",
          "-fps_mode",
          "vfr",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-crf",
          "28",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-b:a",
          "128k",
          "-movflags",
          "+faststart",
          vfr,
        ]);
        const vfrReport = await checkRender({ file: vfr, plan, cutFile: cutAudio });
        expect(vfrReport.passed).toBe(false);
        expect(vfrReport.findings.map((f) => f.rule)).toEqual(["render_constant_fps"]);

        // Audio 200 ms shorter than video.
        await generateBaseReel(shortAudio, cutAudio, { audioDurationSec: 3.8 });
        const shortReport = await checkRender({ file: shortAudio, plan, cutFile: cutAudio });
        expect(shortReport.passed).toBe(false);
        expect(shortReport.findings.map((f) => f.rule)).toEqual(["render_av_sync"]);

        // 1 s black stretch from 1.0 s to 2.0 s.
        await generateBaseReel(black, cutAudio, {
          vf: "drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='between(t,1,2)',format=yuv420p",
        });
        const blackReport = await checkRender({ file: black, plan, cutFile: cutAudio });
        expect(blackReport.passed).toBe(false);
        expect(blackReport.findings.map((f) => f.rule)).toEqual(["render_black_stretch"]);

        // 3 dB too loud (true peak stays below -1 dBFS because of the -4.5 dB ceiling above).
        await generateModulatedAudio(loudAudio, 4, "volume=3dB");
        await generateBaseReel(loud, loudAudio);
        const loudReport = await checkRender({ file: loud, plan, cutFile: cutAudio });
        expect(loudReport.passed).toBe(false);
        expect(loudReport.findings.map((f) => f.rule)).toEqual(["render_loudness"]);

        // Voice shifted +100 ms late relative to cutFile (trimmed back to 4.0 s).
        await generateModulatedAudio(shiftedAudio, 4, "adelay=100|100,atrim=0:4");
        await generateBaseReel(shifted, shiftedAudio);
        const shiftedReport = await checkRender({ file: shifted, plan, cutFile: cutAudio });
        expect(shiftedReport.passed).toBe(false);
        // All three sync windows (start, middle, end) catch the 100 ms shift.
        expect(shiftedReport.findings).toHaveLength(3);
        expect(new Set(shiftedReport.findings.map((f) => f.rule))).toEqual(
          new Set(["render_voice_sync"]),
        );
        for (const finding of shiftedReport.findings) {
          const match = finding.reason.match(/(\d+) ms late/);
          expect(match).not.toBeNull();
          const lagMs = Number(match![1]);
          // ~100 ms adelay plus ~21 ms AAC priming delay when -use_editlist 0 is set.
          expect(lagMs).toBeGreaterThanOrEqual(95);
          expect(lagMs).toBeLessThanOrEqual(130);
        }
      }),
    60_000,
  );

  it(
    "catches a non-black frozen stretch longer than 0.4 s",
    () =>
      temporary(async (dir) => {
        const cutAudio = join(dir, "cut.wav");
        const frozen = join(dir, "frozen.mp4");
        await generateModulatedAudio(cutAudio, 4);
        // Freeze frame 0 for the whole 4 s on a non-black test pattern.
        await ffmpeg([
          "-f",
          "lavfi",
          "-i",
          "testsrc2=size=1080x1920:rate=30:duration=4",
          "-i",
          cutAudio,
          "-map",
          "0:v:0",
          "-map",
          "1:a:0",
          "-vf",
          "trim=end_frame=1,loop=loop=119:size=1:start=0,setpts=N/(30*TB),format=yuv420p",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-crf",
          "28",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-movflags",
          "+faststart",
          frozen,
        ]);
        const report = await checkRenderFile(frozen, { aspect: "9:16", expectedDurationMs: 4000 });
        expect(report.passed).toBe(false);
        expect(report.findings.map((f) => f.rule)).toEqual(["render_frozen_stretch"]);
        const expected = { aspect: "9:16", expectedDurationMs: 4000 } as const;
        expect((await checkRenderFile(frozen, { ...expected, maxFrozenSec: 5 })).passed).toBe(true);
        expect((await checkRenderFile(frozen, { ...expected, maxFrozenSec: 3 })).passed).toBe(
          false,
        );
      }),
    30_000,
  );

  it(
    "checks the resolution of the aspect it is given",
    () =>
      temporary(async (dir) => {
        const cutAudio = join(dir, "cut.wav");
        const good = join(dir, "good.mp4");
        await generateModulatedAudio(cutAudio, 4);
        await generateBaseReel(good, cutAudio);
        const report = await checkRender({
          file: good,
          plan: testPlan(4000),
          cutFile: cutAudio,
          aspect: "16:9",
        });
        expect(report.passed).toBe(false);
        expect(report.findings.map((f) => f.rule)).toEqual(["render_resolution"]);
      }),
    30_000,
  );

  it(
    "isolates resolution, audio format and plan length failures",
    () =>
      temporary(async (dir) => {
        const cutAudio = join(dir, "cut.wav");
        const small = join(dir, "small.mp4");
        const r44 = join(dir, "r44.mp4");
        const good = join(dir, "good.mp4");

        await generateModulatedAudio(cutAudio, 4);

        await generateBaseReel(small, cutAudio, { size: "720x1280" });
        const smallReport = await checkRenderFile(small, {
          aspect: "9:16",
          expectedDurationMs: 4000,
        });
        expect(smallReport.passed).toBe(false);
        expect(smallReport.findings.map((f) => f.rule)).toEqual(["render_resolution"]);

        await generateBaseReel(r44, cutAudio, { sampleRate: 44100, editList: false });
        const r44Report = await checkRenderFile(r44, {
          aspect: "9:16",
          expectedDurationMs: 4000,
        });
        expect(r44Report.passed).toBe(false);
        expect(r44Report.findings.map((f) => f.rule)).toEqual(["render_audio_format"]);
        expect(r44Report.findings[0]!.reason).toContain("44100 Hz");

        await generateBaseReel(good, cutAudio);
        const durationReport = await checkRenderFile(good, {
          aspect: "9:16",
          expectedDurationMs: 5000,
        });
        expect(durationReport.passed).toBe(false);
        expect(durationReport.findings.map((f) => f.rule)).toEqual(["render_duration"]);

        // 119.6 frames of plan draw as 120, and the sound's start-up adds 21 ms more.
        const plain = join(dir, "plain.mp4");
        await generateBaseReel(plain, cutAudio, { editList: false });
        const uneven = await checkRenderFile(plain, { aspect: "9:16", expectedDurationMs: 3986 });
        expect(uneven.findings).toEqual([]);
      }),
    60_000,
  );

  it(
    "does not flag a still speaker whose mouth moves as frozen",
    () =>
      temporary(async (dir) => {
        const cutAudio = join(dir, "cut.wav");
        const still = join(dir, "still.mp4");
        await generateModulatedAudio(cutAudio, 4);
        // https://ffmpeg.org/ffmpeg-filters.html#overlay-1
        // https://ffmpeg.org/ffmpeg-filters.html#freezedetect
        await ffmpeg([
          "-f",
          "lavfi",
          "-i",
          "color=c=0x806050:s=1080x1920:r=30:d=4",
          "-f",
          "lavfi",
          "-i",
          "color=c=0x402020:s=200x80:r=30:d=4",
          "-i",
          cutAudio,
          "-filter_complex",
          "[0:v]drawbox=x=340:y=500:w=400:h=520:color=0xd0a080:t=fill[bg];[bg][1:v]overlay=x=440:y='840+20*sin(2*PI*4*t)',format=yuv420p[v]",
          "-map",
          "[v]",
          "-map",
          "2:a:0",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-crf",
          "28",
          "-pix_fmt",
          "yuv420p",
          "-fps_mode",
          "cfr",
          "-r",
          "30",
          "-c:a",
          "aac",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-b:a",
          "128k",
          "-movflags",
          "+faststart",
          "-use_editlist",
          "0",
          still,
        ]);
        const report = await checkRenderFile(still, { aspect: "9:16", expectedDurationMs: 4000 });
        expect(report.findings.map((f) => f.rule)).toEqual([]);
        expect(report.passed).toBe(true);
      }),
    30_000,
  );

  it("uses the same loudness target as the mixer and a peak ceiling at or above the mixer's", () => {
    expect(CRAFT_RULES.render_loudness.threshold.targetLufs).toBe(mixLimits.targetLufs);
    expect(CRAFT_RULES.render_loudness.threshold.toleranceLu).toBe(mixLimits.toleranceLu);
    expect(mixLimits.truePeakDbtp).toBeLessThanOrEqual(
      CRAFT_RULES.render_true_peak.threshold.maxDbfs,
    );
  });
});

describe("contactSheet", () => {
  it(
    "covers a 90 s clip all the way into its last ten seconds and stays under 400 kB",
    () =>
      temporary(async (dir) => {
        const longVideo = join(dir, "long-90s.mp4");
        const sheet = join(dir, "sheet.jpg");
        const lastCell = join(dir, "last-cell.rgb");

        // Blue for 0..80 s, solid bright red for 80..90 s so the final tile proves
        // pixels came from the last ten seconds rather than stopping at 10.5 s.
        await ffmpeg([
          "-f",
          "lavfi",
          "-i",
          "color=c=blue:s=270x480:r=30:d=80",
          "-f",
          "lavfi",
          "-i",
          "color=c=red:s=270x480:r=30:d=10",
          "-filter_complex",
          "[0:v][1:v]concat=n=2:v=1:a=0,format=yuv420p[v]",
          "-map",
          "[v]",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-crf",
          "35",
          "-g",
          "30",
          longVideo,
        ]);

        const result = await contactSheet(longVideo, sheet);
        expect(result.sizeBytes).toBeGreaterThan(0);
        expect(result.sizeBytes).toBeLessThanOrEqual(400_000);
        expect(result.timestampsMs.at(-1)!).toBeGreaterThanOrEqual(80_000);
        expect(result.timestampsMs.at(-1)!).toBeLessThanOrEqual(90_000);

        // Sample the center pixel of the final (bottom-right) cell in the sheet JPEG.
        const cellW = Math.round(
          Number(
            (
              await run("ffprobe", [
                "-v",
                "error",
                "-show_entries",
                "stream=width",
                "-of",
                "csv=p=0",
                sheet,
              ])
            ).stdout.trim(),
          ) / result.cols,
        );
        const cropX = (result.cols - 1) * cellW + Math.floor(cellW / 2);
        const heightOut = Number(
          (
            await run("ffprobe", [
              "-v",
              "error",
              "-show_entries",
              "stream=height",
              "-of",
              "csv=p=0",
              sheet,
            ])
          ).stdout.trim(),
        );
        const cellH = Math.round(heightOut / result.rows);
        const cropY = (result.rows - 1) * cellH + Math.floor(cellH / 2);
        const { stdout } = await run("ffmpeg", [
          "-v",
          "error",
          "-i",
          sheet,
          "-vf",
          `crop=4:4:${cropX}:${cropY}`,
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgb24",
          lastCell,
        ]);
        expect(stdout).toBe("");
        const { readFile } = await import("node:fs/promises");
        const rgb = await readFile(lastCell);
        const [r, g, b] = [rgb[0]!, rgb[1]!, rgb[2]!];
        expect(r).toBeGreaterThan(180);
        expect(b).toBeLessThan(80);
        expect(g).toBeLessThan(80);
      }),
    60_000,
  );
});
