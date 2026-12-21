import { expect, it } from "vitest";
import { scheduleEffects, type SfxCue } from "./cues";
import { placeFilmEffects } from "./placement";

const key = (atMs: number): SfxCue => ({ sound: "terminal-key", gain: 0.1, atMs });
const word = (startMs: number, endMs: number, text: string, highlight = false) => ({
  startMs,
  endMs,
  text,
  highlight,
});

it("lands at the closest usable gap on either side and respects the inclusive 250 ms limit", () => {
  const words = [word(400, 900, "₹३५")];
  const hits = (ms: number) =>
    scheduleEffects(placeFilmEffects([key(ms)], words, 1200), words, 1200).map((x) => x.hitMs);
  expect(hits(401)).toEqual([374]);
  expect(hits(649)).toEqual([]);
  expect(hits(650)).toEqual([900]);
  expect(hits(899)).toEqual([900]);
  expect(hits(950)).toEqual([983]);
});

it("protects highlighted phrases, even if only the delayed transient hits a stressed word", () => {
  const words = [
    word(0, 200, "one"),
    word(200, 400, "crore"),
    word(450, 600, "now"),
    word(650, 750, "up", true),
  ];
  const captions = [word(0, 400, "₹1 crore", true)];
  for (let ms = 0; ms < 900; ms++) {
    const placed = placeFilmEffects([key(ms)], words, 900, captions);
    for (const { hitMs } of scheduleEffects(placed, words, 900)) {
      expect(hitMs).toBeGreaterThanOrEqual(400);
      expect(hitMs < 650 || hitMs >= 750).toBe(true);
      expect(Math.abs(hitMs - ms)).toBeLessThanOrEqual(250);
    }
  }
  expect(placeFilmEffects([key(50)], words, 900, captions)).toEqual([]);
  expect(placeFilmEffects([key(300)], words, 900, captions)).toHaveLength(1);
  expect(placeFilmEffects([key(620)], words, 900, captions)).toHaveLength(1);
});

it("drops a hit with no silence before the film ends and keeps ordinary speech", () => {
  const words = [word(0, 500, "the"), word(500, 900, "end", true)];
  expect(placeFilmEffects([key(300), key(820)], words, 900)).toEqual([key(300)]);
});

it("applies craft gain, quiet exceptions and repeat limits after moving collisions", () => {
  const cues: SfxCue[] = [
    { sound: "stamp", atMs: 100, gain: 0.18 },
    { sound: "bell", atMs: 499, gain: 0.22 },
    { sound: "click-soft", atMs: 520, gain: 0.3 },
    { sound: "stamp", atMs: 999, gain: 0.18 },
    ...[1200, 1300, 1400, 1500].map((atMs) => ({ sound: "relay-click" as const, atMs, gain: 0.1 })),
  ];
  const placed = placeFilmEffects(cues, [], 2000);
  expect(placed.map((c) => c.atMs)).toEqual([499, 520, 999, 1200, 1300]);
  expect(placeFilmEffects(cues.reverse(), [], 2000)).toEqual(placed);
  const words = [word(100, 230, "42")];
  expect(placeFilmEffects([key(201), { ...key(218), gain: 0.2 }], words, 600)).toEqual([
    { ...key(197), gain: 0.2 },
  ]);
});

it("keeps a typed line sounding key by key, and still thins any other repeated sound", () => {
  const run = (sound: SfxCue["sound"]) =>
    placeFilmEffects(
      Array.from({ length: 12 }, (_, i) => ({ sound, gain: 0.1, atMs: 100 + i * 60 })),
      [],
      2000,
    ).length;
  expect(run("typewriter-key")).toBe(12);
  expect(run("relay-click")).toBeLessThan(4);
});
