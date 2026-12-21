import {
  CutMs,
  CutList,
  FramingTrack,
  SourceClip,
  Transcript,
  LOOKS,
  type EditPlanInput,
  type LookId,
} from "../../src/footage";
import { analyseSpeech, chooseLook } from "../../src/meaning";

/** Hand-timed speech with an optional one-second silence removed at a word boundary. */
export function fixture(
  line: string,
  id: LookId = "minimal",
  step = 400,
  join = Infinity,
): EditPlanInput {
  const tokens = line.split(" ");
  const duration = tokens.length * step;
  const sourceDurationMs = duration + (join < duration ? 1000 : 0);
  const transcript = Transcript.parse({
    schemaVersion: 1,
    engine: { name: "fake", model: "manual", modelSha256: null },
    language: "hinglish",
    cutDurationMs: duration,
    gaps: [],
    words: tokens.map((roman, i) => {
      const start = i * step,
        source = start + (start >= join ? 1000 : 0);
      return {
        roman,
        heard: roman,
        language: "hi",
        confidence: 0.95,
        cutStartMs: start,
        cutEndMs: start + step - 40,
        sourceStartMs: source,
        sourceEndMs: source + step - 40,
      };
    }),
  });
  const cut = CutList.parse({
    schemaVersion: 1,
    sourceDurationMs,
    sourceSha256: "b".repeat(64),
    cutDurationMs: duration,
    settings: {
      silenceThresholdDb: -32,
      minSilenceMs: 450,
      padMs: 120,
      minKeepMs: 250,
      joinFadeMs: 10,
    },
    kept: [
      { sourceStartMs: 0, sourceEndMs: Math.min(join, duration), cutStartMs: 0 },
      ...(join < duration
        ? [{ sourceStartMs: join + 1000, sourceEndMs: sourceDurationMs, cutStartMs: join }]
        : []),
    ],
    removed:
      join < duration ? [{ sourceStartMs: join, sourceEndMs: join + 1000, why: "silence" }] : [],
    verified: null,
  });
  const clip = SourceClip.parse({
    schemaVersion: 1,
    declaration: {
      ownFootage: true,
      declaredBy: "operator",
      declaredAt: "2026-12-21T00:00:00Z",
      fileName: "demo.mp4",
    },
    original: {
      storageKey: "demo",
      sha256: "a".repeat(64),
      probe: {
        container: "mp4",
        videoCodec: "h264",
        audioCodec: "aac",
        codedWidth: 1080,
        codedHeight: 1920,
        rotation: 0,
        width: 1080,
        height: 1920,
        durationMs: sourceDurationMs,
        frameRate: { average: 30, variable: false },
        pixelFormat: "yuv420p",
        transfer: "sdr",
        bitDepth: 8,
        audio: { sampleRate: 48000, channels: 2 },
        sizeBytes: 1000,
      },
    },
    normalised: {
      storageKey: "normalised",
      sha256: cut.sourceSha256,
      width: 1080,
      height: 1920,
      fps: 30,
      durationMs: sourceDurationMs,
    },
  });
  const framing = [
    FramingTrack.parse({
      schemaVersion: 1,
      aspect: "9:16",
      detector: "centre",
      confidence: 1,
      sourceWidth: 1080,
      sourceHeight: 1920,
      keys: [{ sourceMs: 0, crop: { left: 0, top: 0, right: 1, bottom: 1 }, face: null }],
    }),
  ];
  const analysis = analyseSpeech(transcript);
  const look = chooseLook(analysis, id, [id]);
  const mode = LOOKS[id].captions.mode;
  const groups =
    mode === "typography"
      ? []
      : transcript.words.flatMap((w, i) => {
          if (i % 2) return [];
          const last = Math.min(i + 1, tokens.length - 1);
          return [
            {
              words: { first: i, last },
              startMs: w.cutStartMs,
              endMs:
                last === tokens.length - 1
                  ? CutMs.parse(duration)
                  : transcript.words[last]!.cutEndMs,
              keyWords: analysis.beats.flatMap((b) =>
                b.emphasis !== null && b.emphasis >= i && b.emphasis <= last ? [b.emphasis] : [],
              ),
            },
          ];
        });
  return {
    clip,
    cut,
    transcript,
    analysis,
    framing,
    look,
    captions: { mode, groups },
    sounds: {
      hook_cut: { effect: "pop", gainDb: -8 },
      cutaway_in: { effect: "click", gainDb: -8 },
      number_land: { effect: "sparkle", gainDb: -14 },
      camera_punch: { effect: "whoosh_short", gainDb: -16 },
    },
    revision: 0,
    feedback: null,
  };
}
