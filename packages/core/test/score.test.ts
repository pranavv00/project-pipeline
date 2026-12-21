import { expect, it } from "vitest";
import type { FilmPlan } from "../src/film";
import { scorePlanForFilm, scorePlanForShort } from "../src/score";

const scene = (startMs: number) => ({ startMs });
const film = {
  chapters: [
    {
      chapter: { mood: "wonder" },
      look: { score: "baroque_pluck" },
      scenes: [scene(120.4), scene(4000.6)],
      cues: [
        { name: "bell", atMs: 500.2 },
        { name: "tick", atMs: 900 },
      ],
    },
    { chapter: { mood: "tense" }, look: { score: "terminal_pulse" }, scenes: [], cues: [] },
    {
      chapter: { mood: "tense" },
      look: { score: "terminal_pulse" },
      scenes: [scene(9000.5), scene(9000.7), scene(12000)],
      cues: [{ name: "boom", atMs: 12000 }],
    },
  ],
} as unknown as FilmPlan;

it("covers the whole soundtrack with one segment per spoken chapter", () => {
  const { segments } = scorePlanForFilm(film, 15000.4);
  expect(segments).toEqual([
    {
      style: "baroque_pluck",
      mood: "wonder",
      durationMs: 9001,
      sections: [0, 120, 4001],
      hits: [{ cue: "bell", atMs: 500 }],
    },
    {
      style: "terminal_pulse",
      mood: "tense",
      durationMs: 5999,
      sections: [0, 2999],
      hits: [{ cue: "boom", atMs: 2999 }],
    },
  ]);
});
it("gives a short one quiet bed that changes with its scenes", () => {
  const { segments } = scorePlanForShort([scene(0), scene(2500), scene(7000)], 7000);
  expect(segments).toMatchObject([{ style: "neutral_bed", durationMs: 7000, sections: [0, 2500] }]);
});
