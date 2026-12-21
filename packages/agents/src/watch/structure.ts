import { words } from "@studio/core";
import { z } from "zod";

export const Hook = z.enum([
  "question",
  "contrast",
  "preview",
  "claim",
  "demonstration",
  "unknown",
]);
export const Beat = z.enum([
  "hook",
  "context",
  "challenge",
  "demo",
  "evidence",
  "reveal",
  "recap",
  "action",
]);
export const Visual = z.enum([
  "presenter",
  "screencast",
  "montage",
  "animation",
  "mixed",
  "unknown",
]);
export const Captions = z.enum(["highlighted", "subtitles", "labels", "none", "unknown"]);
export const Action = z.enum(["follow", "comment", "share", "visit", "none", "unknown"]);
export const Driver = z.enum([
  "curiosity",
  "visible_proof",
  "surprise",
  "utility",
  "relatability",
  "unknown",
]);
export const structure = z.strictObject({
  hookFirstTwoSeconds: Hook,
  beats: z.array(Beat).min(1).max(16),
  visual: Visual,
  captions: Captions,
  action: Action,
  likelyDriver: Driver,
});
export type Structure = z.infer<typeof structure>;
export const refinable = structure.keyof();

/** Measurements only: numbers and flags, never words from the clip. */
export const Signals = z.strictObject({
  speechInFirstTwo: z.boolean(),
  textInFirstTwo: z.boolean(),
  cutInFirstTwo: z.boolean(),
  faceInFirstTwo: z.boolean(),
  pauses: z.int().nonnegative(),
  speechShare: z.number().min(0).max(1),
  faceShare: z.number().min(0).max(1),
  textShare: z.number().min(0).max(1),
  screenShare: z.number().min(0).max(1),
  captionShare: z.number().min(0).max(1),
  frames: z.int().nonnegative(),
});
export type Signals = z.infer<typeof Signals>;

export interface FrameSignal {
  at: number;
  faces: { x: number; y: number; w: number; h: number }[];
  text: { box: { x: number; y: number; w: number; h: number }; text: string }[];
}
export interface SpeechSegment {
  start: number;
  end: number;
}
export interface Cues {
  opensWithQuestion: boolean;
  asksToFollow: boolean;
  asksToShare: boolean;
  asksForComment: boolean;
}
export interface Measured {
  seconds: number;
  cuts: number[];
  speech: SpeechSegment[];
  frames: FrameSignal[];
  cues: Cues | null;
  /** Local only. Used to tell burned-in captions from labels, then discarded. */
  transcript: string;
}

const round = (n: number) => Math.round(n * 100) / 100;
const share = (part: number, whole: number) => (whole ? round(part / whole) : 0);
const linkCue = /\b(link in bio|link below|visit|website|download)\b|लिंक/iu;
const followCue = /\b(follow|subscribe)\b|फॉलो|सब्सक्राइब/iu;

/** Turn frame, speech and cut timing into flags. Frame and speech words stay local. */
function measure(m: Measured) {
  const said = new Set(words(m.transcript).filter((w) => w.length > 2));
  // Text repeated in most frames is a watermark or handle, not a caption or label.
  const counts = new Map<string, number>();
  for (const f of m.frames)
    for (const t of new Set(f.text.map((b) => b.text.toLowerCase().trim())))
      counts.set(t, (counts.get(t) ?? 0) + 1);
  const fixed = (t: string) =>
    m.frames.length >= 4 && (counts.get(t.toLowerCase().trim()) ?? 0) >= m.frames.length * 0.6;
  const frames = m.frames.map((f) => {
    const text = f.text.filter((b) => !fixed(b.text));
    const spoken = text.filter((b) => {
      const ws = words(b.text).filter((w) => w.length > 2);
      return ws.length > 0 && ws.filter((w) => said.has(w)).length / ws.length >= 0.5;
    });
    return {
      at: f.at,
      face: f.faces.some((b) => b.w * b.h >= 0.02),
      text: text.length > 0,
      screen: f.text.length >= 6,
      caption: spoken.length > 0,
      captionWords: spoken.reduce((n, b) => n + words(b.text).length, 0),
      onScreen: text.map((b) => b.text).join(" "),
    };
  });
  const first = frames.filter((f) => f.at < 2);
  const spoken = m.speech.reduce((n, s) => n + Math.max(0, s.end - s.start), 0);
  let pauses = 0;
  for (let i = 1; i < m.speech.length; i++)
    if (m.speech[i]!.start - m.speech[i - 1]!.end >= 0.7) pauses++;
  const signals = Signals.parse({
    speechInFirstTwo: m.speech.some((s) => s.start < 2),
    textInFirstTwo: first.some((f) => f.text),
    cutInFirstTwo: m.cuts.some((t) => t > 0.1 && t < 2),
    faceInFirstTwo: first.some((f) => f.face),
    pauses,
    speechShare: Math.min(1, share(spoken, m.seconds)),
    faceShare: share(frames.filter((f) => f.face).length, frames.length),
    textShare: share(frames.filter((f) => f.text).length, frames.length),
    screenShare: share(frames.filter((f) => f.screen).length, frames.length),
    captionShare: share(frames.filter((f) => f.caption).length, frames.length),
    frames: frames.length,
  });
  return { signals, frames };
}

/**
 * A deterministic reading of structure from measurements, used when no live agent runs.
 * `refine` names the fields that are inferences a live agent should confirm.
 */
export function structuralReading(m: Measured) {
  const { signals: s, frames } = measure(m);
  const cpm = (m.cuts.length * 60) / m.seconds;
  const refine = new Set<z.infer<typeof refinable>>([
    "hookFirstTwoSeconds",
    "beats",
    "likelyDriver",
  ]);

  const visual: Structure["visual"] = !s.frames
    ? "unknown"
    : s.screenShare >= 0.4 && s.faceShare < 0.3
      ? "screencast"
      : s.faceShare >= 0.5 && cpm < 30
        ? "presenter"
        : s.faceShare < 0.3 && cpm >= 20
          ? "montage"
          : "mixed";
  if (visual === "mixed" || visual === "unknown") refine.add("visual");

  const textFrames = frames.filter((f) => f.text).length;
  const captionFrames = frames.filter((f) => f.caption);
  const wordsPerCaption = captionFrames.length
    ? captionFrames.reduce((n, f) => n + f.captionWords, 0) / captionFrames.length
    : 0;
  const captions: Structure["captions"] = !frames.length
    ? "unknown"
    : m.speech.length && s.captionShare >= 0.3
      ? wordsPerCaption <= 3.5
        ? "highlighted"
        : "subtitles"
      : s.textShare >= 0.2 && textFrames >= 2
        ? "labels"
        : "none";
  if (captions === "highlighted" || captions === "unknown") refine.add("captions");

  const screenText = frames.map((f) => f.onScreen).join(" ");
  const ending = frames
    .filter((f) => f.at >= m.seconds * 0.75)
    .map((f) => f.onScreen)
    .join(" ");
  const c = m.cues;
  const action: Structure["action"] =
    c?.asksToFollow || followCue.test(ending)
      ? "follow"
      : c?.asksForComment
        ? "comment"
        : c?.asksToShare
          ? "share"
          : linkCue.test(screenText)
            ? "visit"
            : !c && !frames.length
              ? "unknown"
              : "none";
  if (!c) refine.add("action");

  const openingScreen = frames.some((f) => f.at < 2 && f.screen);
  const hook: Structure["hookFirstTwoSeconds"] = c?.opensWithQuestion
    ? "question"
    : openingScreen && !s.faceInFirstTwo
      ? "demonstration"
      : s.cutInFirstTwo && !s.speechInFirstTwo
        ? "preview"
        : s.speechInFirstTwo || s.textInFirstTwo
          ? "claim"
          : "unknown";

  // Sections split at pauses in speech and at cuts, at least three seconds apart.
  const boundaries = [
    ...m.cuts,
    ...m.speech
      .slice(1)
      .flatMap((seg, i) => (seg.start - m.speech[i]!.end >= 0.7 ? [seg.start] : [])),
  ]
    .filter((t) => t > 2 && t < m.seconds - 1.5)
    .sort((a, b) => a - b);
  const sections: number[] = [2];
  const gap = Math.max(3, m.seconds / 8);
  for (const t of boundaries) if (t - sections.at(-1)! >= gap) sections.push(t);
  // The first section after the hook is context and the last is the close.
  const middle = sections
    .slice(1, -1)
    .slice(0, 12)
    .map((start, i) => {
      const end = sections[i + 2] ?? m.seconds;
      const inside = frames.filter((f) => f.at >= start && f.at < end);
      return inside.some((f) => f.screen) || visual === "screencast" ? "demo" : "evidence";
    });
  const close: Structure["beats"][number] =
    action === "none" || action === "unknown" ? "recap" : "action";
  const beats: Structure["beats"] =
    !s.frames && !m.speech.length && !m.cuts.length && !c
      ? ["hook"]
      : m.seconds < 6
        ? ["hook", close === "action" ? "action" : "reveal"]
        : ["hook", "context", ...middle, close];

  const likelyDriver: Structure["likelyDriver"] =
    hook === "question"
      ? "curiosity"
      : hook === "demonstration" || visual === "screencast"
        ? "visible_proof"
        : hook === "preview" || visual === "montage"
          ? "surprise"
          : hook === "unknown"
            ? "unknown"
            : "utility";

  return {
    card: structure.parse({
      hookFirstTwoSeconds: hook,
      beats,
      visual,
      captions,
      action,
      likelyDriver,
    }),
    signals: s,
    refine: [...refine],
  };
}
