import { spawnSync } from "node:child_process";
import {
  analyseSpeech,
  buildEditPlan,
  chooseLook,
  CutList,
  FramingTrack,
  groupCaptions,
  LOOKS,
  SourceClip,
  Transcript,
  type EditPlan,
  type LookId,
} from "@studio/core";

/** Hinglish speech with a question, a figure, steps, a verdict and a close, so each look shows its range. */
export const SPEECH =
  "Kya aap bhi har roz editing mein time waste karte ho? Main pehle bilkul yahi karta tha. " +
  "Phir maine ek simple system banaya. Ab 80 percent kaam automatic ho jaata hai. " +
  "Pehle silence kaato, phir captions lagao, phir proof dikhao. " +
  "Do log bhi kaafi hain. Talent nahi chahiye. Bas roz ek video banao, yahi sach hai.";

/** Where the drawn speaker's face is, as fractions of the frame. */
const FACE = { left: 0.31, top: 0.2, right: 0.69, bottom: 0.47 };

/** The plan the real pipeline builds for a line of speech, with the drawn speaker's face in frame. */
export function spokenPlan(look: LookId, speech = SPEECH, stepMs = 340): EditPlan {
  const tokens = speech.split(" ");
  const durationMs = tokens.length * stepMs;
  const transcript = Transcript.parse({
    schemaVersion: 1,
    engine: { name: "fake", model: "drawn-speaker", modelSha256: null },
    language: "hinglish",
    cutDurationMs: durationMs,
    gaps: [],
    words: tokens.map((roman, i) => ({
      roman,
      heard: roman,
      language: "hi",
      confidence: 0.95,
      cutStartMs: i * stepMs,
      cutEndMs: (i + 1) * stepMs - 40,
      sourceStartMs: i * stepMs,
      sourceEndMs: (i + 1) * stepMs - 40,
    })),
  });
  const file = { width: 1080, height: 1920, durationMs };
  const clip = SourceClip.parse({
    schemaVersion: 1,
    declaration: {
      ownFootage: true,
      declaredBy: "operator",
      declaredAt: "2026-12-22T00:00:00Z",
      fileName: "drawn-speaker.mp4",
    },
    original: {
      storageKey: "drawn-speaker",
      sha256: "a".repeat(64),
      probe: {
        ...file,
        container: "mp4",
        videoCodec: "h264",
        audioCodec: "aac",
        codedWidth: 1080,
        codedHeight: 1920,
        rotation: 0,
        frameRate: { average: 30, variable: false },
        pixelFormat: "yuv420p",
        transfer: "sdr",
        bitDepth: 8,
        audio: { sampleRate: 48000, channels: 2 },
        sizeBytes: 1000,
      },
    },
    normalised: { ...file, storageKey: "normalised", sha256: "b".repeat(64), fps: 30 },
  });
  const cut = CutList.parse({
    schemaVersion: 1,
    sourceSha256: "b".repeat(64),
    sourceDurationMs: durationMs,
    cutDurationMs: durationMs,
    settings: {
      silenceThresholdDb: -32,
      minSilenceMs: 450,
      padMs: 120,
      minKeepMs: 250,
      joinFadeMs: 8,
    },
    kept: [{ sourceStartMs: 0, sourceEndMs: durationMs, cutStartMs: 0 }],
    removed: [],
    verified: null,
  });
  const framing = FramingTrack.parse({
    schemaVersion: 1,
    aspect: "9:16",
    detector: "face",
    confidence: 1,
    sourceWidth: 1080,
    sourceHeight: 1920,
    keys: [{ sourceMs: 0, crop: { left: 0, top: 0, right: 1, bottom: 1 }, face: FACE }],
  });
  const analysis = analyseSpeech(transcript);
  const built = buildEditPlan({
    clip,
    cut,
    transcript,
    analysis,
    framing: [framing],
    look: chooseLook(analysis, look, [look]),
    captions: groupCaptions(transcript, LOOKS[look].captions),
    sounds: {
      hook_cut: { effect: "pop", gainDb: -18 },
      cutaway_in: { effect: "pop", gainDb: -9 },
      number_land: { effect: "pop", gainDb: -10 },
      camera_punch: { effect: "whoosh_short", gainDb: -18 },
    },
    revision: 0,
    feedback: null,
  });
  if (!built.ok) throw new Error(built.reason);
  return built.plan;
}

const W = 270;
const H = 480;

/**
 * Draws a talking cartoon speaker in a lit room, frame by frame, with a voice-like
 * tone. A drawing, so no test or proof ever needs a real person's footage.
 */
export function makeSpeakerClip(file: string, durationMs: number): void {
  const frames = Math.ceil((durationMs * 30) / 1000);
  const video = Buffer.alloc(frames * W * H * 3);
  const inside = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  for (let f = 0, o = 0; f < frames; f++) {
    const t = f / 30;
    const cx = 135 + 6 * Math.sin(t * 1.3);
    const cy = 162 + 3 * Math.sin(t * 2.1);
    const mouth = 3 + 6 * Math.abs(Math.sin(t * 9) * Math.sin(t * 2.3));
    const blink = t % 2.7 < 0.12 ? 1 : 5;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++, o += 3) {
        const lamp = Math.max(0, 1 - Math.hypot(x - 225, y - 90) / 210);
        let c = [58 + 120 * lamp, 62 + 80 * lamp, 74 + 30 * lamp];
        if (x > 18 && x < 78 && y > 60 && y < 190) c = y % 44 < 5 ? [92, 66, 44] : [76, 84, 96];
        if (inside(x, y, cx, 470, 128, 190)) c = [44, 92, 118];
        if (x > cx - 22 && x < cx + 22 && y > cy + 45 && y < 300) c = [176, 118, 86];
        if (inside(x, y, cx, cy - 8, 53, 66)) c = [34, 26, 24];
        if (inside(x, y, cx, cy + 4, 46, 58)) c = [206, 146, 108];
        for (const side of [-1, 1]) {
          if (inside(x, y, cx + side * 18, cy - 6, 8, blink)) c = [250, 248, 244];
          if (inside(x, y, cx + side * 18, cy - 6, 3.4, Math.min(blink, 3.4))) c = [24, 20, 20];
        }
        if (inside(x, y, cx, cy + 32, 14, mouth)) c = [112, 34, 38];
        const grain = ((x * 13 + y * 7 + f * 31) % 9) - 4;
        for (let k = 0; k < 3; k++) video[o + k] = Math.max(0, Math.min(255, c[k]! + grain));
      }
  }
  const done = spawnSync(
    "ffmpeg",
    [
      ...["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`],
      ...["-r", "30", "-i", "-", "-f", "lavfi", "-i"],
      `aevalsrc=sin(2*PI*180*t)*(0.5+0.25*sin(12*t)+0.2*sin(17*t)):s=48000:d=${durationMs / 1000}`,
      ...["-vf", "scale=1080:1920:flags=bicubic,format=yuv420p"],
      ...["-af", "aformat=channel_layouts=stereo,loudnorm=I=-14:TP=-2:LRA=7", "-ar", "48000"],
      ...["-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", file],
    ],
    { input: video, maxBuffer: 1 << 26 },
  );
  if (done.status !== 0) throw new Error(String(done.stderr));
}
