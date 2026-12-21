import { expect, it } from "vitest";
import { safeCard } from "../src/watch";
import { structuralReading, type Measured, type FrameSignal } from "../src/watch/structure";

const empty: Measured = {
  seconds: 12,
  frames: [],
  speech: [],
  cuts: [],
  transcript: "",
  cues: null,
};
const box = { x: 0, y: 0, w: 0.3, h: 0.4 };
function frame(at: number, labels: string[], face = false): FrameSignal {
  return { at, faces: face ? [box] : [], text: labels.map((text) => ({ box, text })) };
}

it("keeps only measurements and categories from speech, faces, captions and cuts", () => {
  const reading = structuralReading({
    seconds: 12,
    cuts: [1, 5, 9],
    speech: [
      { start: 0, end: 4 },
      { start: 5, end: 10 },
    ],
    transcript: "can sunlight power electric trains across mountains",
    cues: {
      opensWithQuestion: true,
      asksToFollow: false,
      asksToShare: false,
      asksForComment: false,
    },
    frames: [
      frame(0, ["watermark", "sunlight"], true),
      frame(1, ["watermark", "electric trains"], true),
      frame(6, ["watermark"], true),
      frame(10, ["watermark", "subscribe"]),
    ],
  });
  expect(reading.card).toEqual({
    hookFirstTwoSeconds: "question",
    beats: ["hook", "context", "evidence", "action"],
    visual: "presenter",
    captions: "highlighted",
    action: "follow",
    likelyDriver: "curiosity",
  });
  expect(reading.signals).toEqual({
    speechInFirstTwo: true,
    faceInFirstTwo: true,
    textInFirstTwo: true,
    cutInFirstTwo: true,
    pauses: 1,
    speechShare: 0.75,
    faceShare: 0.75,
    textShare: 0.75,
    screenShare: 0,
    captionShare: 0.5,
    frames: 4,
  });
  expect(reading.refine).toContain("captions");
  expect(JSON.stringify(reading)).not.toMatch(/watermark|sunlight|electric|subscribe/i);
});

it("distinguishes missing evidence, a silent preview and a screen demonstration", () => {
  expect(structuralReading(empty).card).toEqual({
    hookFirstTwoSeconds: "unknown",
    beats: ["hook"],
    visual: "unknown",
    captions: "unknown",
    action: "unknown",
    likelyDriver: "unknown",
  });
  expect(
    structuralReading({ ...empty, cuts: [1, 2, 3, 4], frames: [frame(2, [])] }).card,
  ).toMatchObject({
    visual: "montage",
    hookFirstTwoSeconds: "preview",
    likelyDriver: "surprise",
  });
  const screen = ["search", "tabs", "files", "open", "save", "edit"];
  expect(
    structuralReading({ ...empty, frames: [frame(0, screen), frame(6, screen)], cuts: [5, 9] })
      .card,
  ).toMatchObject({
    visual: "screencast",
    hookFirstTwoSeconds: "demonstration",
    beats: ["hook", "context", "demo", "recap"],
    captions: "labels",
  });
});

it("checks strings across nested card arrays and intervening non-string measurements", () => {
  const { card, signals } = structuralReading(empty);
  const value = {
    ...card,
    action: "comment",
    likelyDriver: "utility",
    seconds: 12,
    cutsPerMinute: 0,
    wordsPerMinute: null,
    reading: "structural",
    signals,
    refine: ["visual", "captions", "action"],
  };
  expect(() => safeCard(value, "comment utility structural visual captions action")).toThrow(
    "Unsafe format",
  );
  expect(safeCard(value, "utility structural visual captions action")).toEqual(value);
});
