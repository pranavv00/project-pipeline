import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Short, ShortsProgress } from "@studio/core";
import type * as Make from "@studio/workflows/shorts";
import { shorts } from "./shorts";

const makeShorts = vi.hoisted(() => vi.fn<typeof Make.makeShorts>());
vi.mock("@studio/workflows/shorts", async (load) => ({
  ...(await load<typeof Make>()),
  makeShorts,
}));

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "studio-shorts-"));
  await writeFile(join(dir, "talk.mp4"), "a video");
  makeShorts.mockReset();
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function run(values: Record<string, string | boolean>, args = [join(dir, "talk.mp4")]) {
  const said: string[] = [];
  const say = (line: string) => void said.push(line);
  const code = await shorts({
    ...{ values, args, rt: undefined as never, out: say },
    fail: (line) => (say(line), 1),
  });
  return { code, said: said.join("\n") };
}

const moment = (id: string, title: string) => ({
  ...{ id, title, sourceStartMs: 61_000, sourceEndMs: 90_000, lengthMs: 25_000, score: 1 },
  reason: "It opens with a direct question.",
});
const done = (id: string, title: string): Short => ({
  ...moment(id, title),
  ...{ state: "done", durationMs: 25_000, made: "chat", sensitive: ["election"] },
});
/** Stands in for the real run: writes the film of each finished short and reports the lot. */
const making =
  (list: Short[]) =>
  async (...[, folder, , report]: Parameters<typeof makeShorts>) => {
    const now: ShortsProgress = { recordingMs: 600_000, heardMs: 600_000, shorts: list };
    for (const { id } of list) await writeFile(join(folder, id + ".mp4"), "film " + id);
    await report?.onChange?.(now);
    return now;
  };

it("refuses to start without a recording, rights, a local file or choices it knows", async () => {
  expect((await run({ own: true }, [])).said).toContain("one recording");
  expect((await run({})).said).toContain("--own");
  expect((await run({ own: true }, ["https://example.com/a.mp4"])).said).toContain("not a URL");
  expect((await run({ own: true }, [join(dir, "none.mp4")])).said).toContain("No file");
  for (const [flag, value] of [
    ["count", "0"],
    ["count", "11"],
    ["length", "19"],
    ["length", "1.5"],
    ["language", "fr"],
    ["look", "billboard"],
  ] as const)
    expect((await run({ own: true, [flag]: value })).said).toContain("--" + flag);
  await mkdir(join(dir, "full"));
  await writeFile(join(dir, "full", "mine.txt"), "keep");
  expect((await run({ own: true, out: join(dir, "full") })).said).toContain("already has files");
  expect(makeShorts).not.toHaveBeenCalled();
});

it("leaves each short under its place and first words, with where it came from and why", async () => {
  makeShorts.mockImplementation(
    making([done("a", "Why do people quit?"), done("b", "40% of it…")]),
  );
  const { code, said } = await run({ own: true, count: "3", length: "30", language: "en" });
  expect(code).toBe(0);
  const folder = join(dir, "talk-shorts");
  expect(await readdir(folder)).toEqual(["1-why-do-people-quit.mp4", "2-40-of-it.mp4"]);
  expect(await readFile(join(folder, "2-40-of-it.mp4"), "utf8")).toBe("film b");
  expect(said).toContain("1:01 to 1:30 in the recording, 0:25 long, chat look");
  expect(said).toContain("It opens with a direct question.");
  expect(said).toContain("Touches on election");
  expect(said).toContain("Found 2 moments that stand on their own, not 3.");
  expect(makeShorts.mock.calls[0]![2]).toEqual({ count: 3, lengthSec: 30, language: "en" });
});

it("keeps its place when one fails, and carries on only with the same recording", async () => {
  const failed: Short = { ...moment("b", "Second"), state: "failed", message: "No." };
  makeShorts.mockImplementation(making([done("a", "First"), failed]));
  const first = await run({ own: true, count: "2" });
  expect(first.code).toBe(1);
  expect(first.said).toContain("Failed 2 of 2: No.");
  const folder = join(dir, "talk-shorts");
  expect(await readdir(folder)).toEqual([".unfinished", "1-first.mp4"]);

  await writeFile(join(dir, "other.mp4"), "another video");
  const other = await run({ own: true, out: folder }, [join(dir, "other.mp4")]);
  expect(other.said).toContain("unfinished run of another recording");

  makeShorts.mockImplementation(making([done("a", "First"), done("b", "Second")]));
  expect((await run({ own: true, count: "2" })).said).toContain("Carrying on");
  expect(await readdir(folder)).toEqual(["1-first.mp4", "2-second.mp4"]);
});
