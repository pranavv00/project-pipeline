import { expect, test } from "vitest";
import { direct, DIRECTOR, type Shot, type Turn } from "./director";

const turns = (...list: [number, number, number][]): Turn[] =>
  list.map(([speaker, from, to]) => ({ speaker, startMs: from * 1000, endMs: to * 1000 }));
const at = (shots: Shot[], sec: number) =>
  shots.find((s) => s.startMs <= sec * 1000 && sec * 1000 < s.endMs)?.view;
const seats = [0, 1];

test("opens on everyone, then shows whoever is talking", () => {
  const shots = direct(turns([0, 0, 10], [1, 10.3, 20], [0, 20.2, 30]), seats, 30_000);
  expect([1, 6, 15, 25].map((s) => at(shots, s))).toEqual(["wide", 0, 1, 0]);
});

test("shows the next speaker just before the first word", () => {
  const shots = direct(turns([0, 0, 10], [1, 10.5, 20]), seats, 20_000);
  const cut = shots.find((s) => s.view === 1)!.startMs;
  expect(cut).toBeGreaterThanOrEqual(10_000);
  expect(cut).toBeLessThan(10_500);
});

test("a short yes from the listener does not change the picture", () => {
  const shots = direct(turns([0, 0, 12], [1, 8, 8.5], [0, 12, 20]), seats, 20_000);
  expect(shots.map((s) => s.view)).toEqual(["wide", 0]);
});

test("shows everyone while people talk over each other", () => {
  const shots = direct(turns([0, 0, 16], [1, 10, 25]), seats, 25_000);
  expect([5, 13, 22].map((s) => at(shots, s))).toEqual([0, "wide", 1]);
});

test("quick exchanges never make a shot shorter than the minimum", () => {
  const quick = Array.from({ length: 60 }, (_, i): [number, number, number] => [
    i % 2,
    i * 0.9,
    i * 0.9 + 0.8,
  ]);
  for (const shot of direct(turns(...quick), seats, 54_000))
    expect(shot.endMs - shot.startMs).toBeGreaterThanOrEqual(DIRECTOR.minShotMs);
});

test("a long speech gets a look at the listener on a pause", () => {
  const shots = direct(turns([0, 0, 21], [0, 21.4, 60], [1, 60, 70]), seats, 70_000);
  expect(shots.filter((s) => s.startMs < 59_000).map((s) => s.view)).toContain(1);
  expect(shots.some((s) => s.startMs === 21_000)).toBe(true);
  for (const s of shots) expect(s.endMs - s.startMs).toBeLessThanOrEqual(DIRECTOR.maxShotMs);
});

test("shots cover the recording with no gap, also when nobody talks", () => {
  for (const list of [turns(), turns([1, 2, 9], [0, 15, 40])]) {
    const shots = direct(list, [1, 0], 45_050);
    expect(shots[0]!.startMs).toBe(0);
    expect(shots.at(-1)!.endMs).toBe(45_050);
    shots.slice(1).forEach((s, i) => expect(s.startMs).toBe(shots[i]!.endMs));
  }
  expect(at(direct(turns([1, 2, 9]), [1, 0], 10_000), 6)).toBe(0);
});

test("half an hour is planned in seconds", () => {
  const list = Array.from({ length: 300 }, (_, i): [number, number, number] => [
    i % 2,
    i * 6,
    i * 6 + 5.5,
  ]);
  const before = performance.now();
  expect(direct(turns(...list), seats, 1_800_000).length).toBeGreaterThan(200);
  expect(performance.now() - before).toBeLessThan(15_000);
});
