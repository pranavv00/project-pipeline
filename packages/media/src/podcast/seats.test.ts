import { expect, test } from "vitest";
import type { Turn } from "./director";
import { cropFor, findSeats, matchVoices, type Face } from "./seats";

const face = (x: number, y = 400, size = 160): Face => ({
  x,
  y,
  width: size,
  height: size * 1.3,
  mouth: { x, y: y + size * 0.4 },
});
const frame = { width: 1920, height: 1080 };

test("finds the people who stay put, and ignores a face that comes and goes", () => {
  const frames = Array.from({ length: 20 }, (_, i) => [
    face(1400 + (i % 5) * 8),
    face(500 - (i % 3) * 10),
    ...(i < 3 ? [face(950, 200, 60)] : []),
  ]);
  expect(findSeats(frames, 2).map((s) => Math.round(s.x / 100))).toEqual([5, 14]);
});

test("refuses a recording that already cuts between cameras", () => {
  const frames = Array.from({ length: 20 }, (_, i) => [face(i % 2 ? 960 : 400, 400, 300)]);
  expect(() => findSeats(frames, 2)).toThrow("one fixed wide shot with 2 faces");
});

test("each crop is 16:9, inside the picture, holds its face and leaves the neighbour out", () => {
  for (const seats of [
    [face(500), face(1400)],
    [face(140), face(1800)],
    [face(700), face(1200)],
  ])
    seats.forEach((own, i) => {
      const crop = cropFor(seats, i, frame);
      const other = seats[1 - i]!;
      expect(crop.width / crop.height).toBeCloseTo(16 / 9, 1);
      expect(crop.x).toBeGreaterThanOrEqual(0);
      expect(crop.y).toBeGreaterThanOrEqual(0);
      expect(crop.x + crop.width).toBeLessThanOrEqual(frame.width);
      expect(crop.y + crop.height).toBeLessThanOrEqual(frame.height);
      expect(own.x - own.width / 2).toBeGreaterThanOrEqual(crop.x);
      expect(own.x + own.width / 2).toBeLessThanOrEqual(crop.x + crop.width);
      const inside =
        other.x + other.width / 2 > crop.x && other.x - other.width / 2 < crop.x + crop.width;
      expect(inside).toBe(false);
    });
});

const turns: Turn[] = [0, 1, 0, 1].map((speaker, i) => ({
  speaker,
  startMs: i * 5000,
  endMs: i * 5000 + 4500,
}));
/** Mouth levels at 10 fps for a seat whose voice is `speaker`. */
const mouth = (speaker: number, moving = 4) =>
  Array.from({ length: 200 }, (_, i) => (Math.floor(i / 50) % 2 === speaker ? moving : 1));

test("gives each voice the mouth that moves with it, whichever side it is on", () => {
  expect(matchVoices(turns, { fps: 10, seats: [mouth(1), mouth(0)] }, 2)).toEqual([1, 0]);
  expect(matchVoices(turns, { fps: 10, seats: [mouth(0), mouth(1)] }, 2)).toEqual([0, 1]);
});

test("does not guess when the mouths say nothing", () => {
  const still = mouth(0, 1);
  expect(() => matchVoices(turns, { fps: 10, seats: [still, still] }, 2)).toThrow("which voice");
});
