import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Short, ShortsProgress } from "@studio/core";
import type { Listener, Transcriber } from "@studio/media";
import { ffmpeg } from "@studio/media/ffmpeg";
import { patternRenderer, placedTranscriber } from "../footage/fixture";
import { keepCorrections } from "../footage/words";
import { edgesOf, filmOf, readShorts, wordsOf, type Only } from "./kept";
import { makeShorts, remakeShort, type ShortsRequest } from "./make";

// Three subjects of 20 seconds, each a tone with short rests that stops for two seconds at the end.
const SUBJECTS = [
  "Why do people quit a habit so soon? The early reward is gone. It feels like work. They stop after two weeks. Make it tiny and keep going every single day. One page is enough for anyone who is busy.",
  "40 percent of my salary was gone by the tenth. I wrote down every payment for a month. Food delivery was the biggest one. That amount now sits in another account. When it is empty we cook at home and save.",
  "Never keep a phone next to your bed. Mine sleeps in the kitchen now. An alarm clock costs very little. The first nights were strange and quiet. By the weekend we fell asleep twenty minutes faster.",
];
const PART_MS = 20_000;
let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "make-shorts-"));
  await ffmpeg([
    ...["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=61"],
    ...["-f", "lavfi", "-i", "sine=frequency=220:sample_rate=48000:duration=61"],
    ...["-af", "volume='if(gt(mod(t,20),18),0,if(lt(mod(t,4),3.4),0.5,0))':eval=frame"],
    ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"],
    join(dir, "talk.mp4"),
  ]);
}, 60_000);
afterAll(() => rm(dir, { recursive: true, force: true }));

/** Says the subjects in the first 17 seconds of every 20, whatever parts it is asked for. */
const hear = vi.fn<Listener["hear"]>((_voice, part) =>
  Promise.resolve(
    SUBJECTS.flatMap((text, subject) => {
      const words = text.split(" ");
      const each = 17_000 / words.length;
      return words.map((word, i) => ({
        ...{ heard: word, roman: word, confidence: 0.9 },
        sourceStartMs: Math.round(subject * PART_MS + i * each),
        sourceEndMs: Math.round(subject * PART_MS + (i + 1) * each - 20),
      }));
    }).filter((w) => w.sourceStartMs >= part.sourceStartMs && w.sourceStartMs < part.sourceEndMs),
  ),
);
beforeEach(() => void hear.mockClear());

/** Captions in the order the shorts are made. `null` stands for a transcriber that breaks. */
function run(
  folder: string,
  spoken: (string | null)[],
  request: Partial<ShortsRequest> = {},
  onChange: (now: ShortsProgress) => void = () => {},
) {
  const steps: number[] = [];
  const made = makeShorts(
    join(dir, "talk.mp4"),
    join(dir, folder),
    { count: 3, lengthSec: 30, language: "en", look: "kinetic", ...request },
    { onStep: (step) => steps.push(step), onChange: (now) => onChange(structuredClone(now)) },
    {
      listener: { hear },
      reelRenderer: patternRenderer,
      transcriber: {
        async transcribe(input) {
          const words = spoken.shift();
          if (!words) throw new Error("The captions could not be written.\n at line 3");
          return placedTranscriber(words, join(dir, folder, "words.json")).transcribe(input);
        },
      },
    },
  );
  return { made, steps };
}

it("makes three shorts, tells how each is going, and goes on past one that fails", async () => {
  const seen: string[] = [];
  // One edit tries three times before it gives up.
  const { made, steps } = run(
    "mixed",
    [SUBJECTS[0]!, null, null, null, SUBJECTS[2]!],
    {},
    ({ shorts }) => seen.push(shorts.map((s) => s.state).join(" ")),
  );
  const { shorts, recordingMs, heardMs } = await made;
  expect(steps).toEqual([0, 1, 2]);
  expect([recordingMs, heardMs]).toEqual([61_000, 61_000]);
  expect([...new Set(seen)].filter(Boolean)).toEqual([
    "waiting waiting waiting",
    "working waiting waiting",
    "done waiting waiting",
    "done working waiting",
    "done failed waiting",
    "done failed working",
    "done failed done",
  ]);
  expect(shorts[1]).toMatchObject({
    message: expect.stringMatching(/The captions could not be written\.$/) as string,
  });
  for (const short of [shorts[0]!, shorts[2]!]) {
    expect(short).toMatchObject({ state: "done", made: "kinetic", sensitive: [] });
    await ffmpeg([
      "-v",
      "error",
      "-xerror",
      "-i",
      filmOf(join(dir, "mixed"), short),
      "-f",
      "null",
      "-",
    ]);
  }
}, 600_000);

it("keeps finished shorts when it runs again, until a run makes others", async () => {
  const { shorts } = JSON.parse(
    await readFile(join(dir, "mixed", "finished.json"), "utf8"),
  ) as ShortsProgress;

  // The finished two are kept as they are, and nothing is heard twice.
  const film = filmOf(join(dir, "mixed"), shorts[0]!);
  const { mtimeMs } = await stat(film);
  const second = await run("mixed", [SUBJECTS[1]!]).made;
  expect(second.shorts.map((s) => s.state)).toEqual(["done", "done", "done"]);
  expect(hear).not.toHaveBeenCalled();
  expect((await stat(film)).mtimeMs).toBe(mtimeMs);
  expect((await readdir(join(dir, "mixed"))).filter((name) => name.startsWith("work-"))).toEqual(
    [],
  );

  // Choices that make nothing at all leave the finished ones where they are.
  const all = async () => (await readdir(join(dir, "mixed"))).filter((n) => n.endsWith(".mp4"));
  await expect(run("mixed", [], { look: "tape", count: 1 }).made).rejects.toThrow(
    "No short could be",
  );
  expect(await all()).toHaveLength(3);
  const note = await readFile(join(dir, "mixed", "finished.json"), "utf8");
  expect(JSON.parse(note)).toEqual(second);

  // Fewer of them: the films nothing shows any more are gone.
  const one = await run("mixed", [], { count: 1 }).made;
  expect(one.shorts).toEqual(second.shorts.slice(0, 1));
  const films = (await readdir(join(dir, "mixed"))).filter((name) => name.endsWith(".mp4"));
  expect(films).toEqual([one.shorts[0]!.id + ".mp4"]);
}, 600_000);

it("makes one short again with other edges and words, and a later run leaves it so", async () => {
  const folder = join(dir, "one");
  // A run that stopped once it had chosen. Text stands in for the films it would have made.
  let chosen: ShortsProgress | undefined;
  const stopped = run("one", [], { count: 2 }, (now) => {
    if (!now.shorts.length) return;
    chosen = now;
    throw new Error("Killed");
  });
  await expect(stopped.made).rejects.toThrow("Killed");
  const shorts = chosen!.shorts.map((s): Short => ({
    ...s,
    ...{ state: "done", made: "kinetic", durationMs: 17_000, sensitive: [] },
  }));
  for (const short of shorts) {
    await writeFile(join(folder, short.id + ".json"), JSON.stringify(short));
    await writeFile(filmOf(folder, short), "film of " + short.title);
  }
  await writeFile(join(folder, "progress.json"), JSON.stringify({ ...chosen, shorts }));
  const [first, other] = shorts as [Short, Short];
  const files = async () => (await readdir(folder)).filter((n) => /short-/.test(n)).sort();
  const before = await files();
  const again = (
    transcribe: Transcriber["transcribe"],
    edges?: Only["edges"],
    recording = "talk.mp4",
  ) =>
    remakeShort(
      join(dir, recording),
      folder,
      { short: first.id, edges },
      { reelRenderer: patternRenderer, transcriber: { transcribe } },
    );
  const deaf = vi.fn<Transcriber["transcribe"]>(() => Promise.reject(new Error("No sound.")));
  const near = (await edgesOf(folder, first))!;
  const edges = {
    sourceStartMs: near.sentences[near.first + 1]!.sourceStartMs,
    sourceEndMs: near.sentences[near.last]!.sourceEndMs,
  };

  // One that fails leaves every file as it was.
  await expect(again(deaf, { ...edges, sourceEndMs: 1 })).rejects.toThrow("whole sentence");
  await expect(again(deaf, edges, "gone.mp4")).rejects.toThrow();
  expect(await files()).toEqual(before);

  const rest = near.sentences
    .slice(near.first + 1, near.last + 1)
    .map((s) => s.text)
    .join(" ");
  const moved = await again(
    (input) => placedTranscriber(rest, join(folder, "words.json")).transcribe(input),
    edges,
  );
  expect(moved).toMatchObject({ ...edges, id: first.id, take: 1, title: rest.split(".")[0] });

  // Corrected words are drawn without listening again, and the edges stay.
  await keepCorrections(wordsOf(folder, moved), "en", { 0: "Fixed" });
  const fixed = await again(deaf);
  expect(fixed).toMatchObject({
    ...edges,
    take: 2,
    title: expect.stringMatching(/^Fixed /) as string,
  });
  expect(deaf).not.toHaveBeenCalled();

  // The same choices again keep it where it was put, and make nothing.
  expect((await run("one", [], { count: 2 }).made).shorts).toEqual([fixed, other]);
  expect((await readShorts(folder))!.shorts).toEqual([fixed, other]);
  expect(await files()).toEqual(
    [first.id + ".2", first.id + ".2.mp4", first.id + ".json"]
      .concat(before.filter((n) => n.startsWith(other.id)))
      .sort(),
  );
  expect(await readFile(filmOf(folder, other), "utf8")).toBe("film of " + other.title);
}, 600_000);

it("carries on after a crash with the parts it had heard and the shorts it had finished", async () => {
  hear.mockImplementationOnce(hear.getMockImplementation()!).mockImplementationOnce(() => {
    throw new Error("Power cut");
  });
  await expect(run("crash", []).made).rejects.toThrow("Power cut");
  const heard = hear.mock.calls.length;
  expect(heard).toBe(2);

  hear.mockClear();
  // It stops for good while the second short is in the making, as a killed process does.
  const stopped = run("crash", [SUBJECTS[0]!], {}, ({ shorts }) => {
    if (shorts[1]?.state === "working") throw new Error("Killed");
  });
  await expect(stopped.made).rejects.toThrow("Killed");
  expect(hear.mock.calls.map(([, part]) => part.sourceStartMs)).not.toContain(0);

  hear.mockClear();
  const { shorts } = await run("crash", [SUBJECTS[1]!, SUBJECTS[2]!]).made;
  expect(shorts.map((s) => s.state)).toEqual(["done", "done", "done"]);
  expect(hear).not.toHaveBeenCalled();
}, 600_000);

it("changes a look that cannot show fast speech, but never one you chose", async () => {
  const fast = SUBJECTS[0]! + " " + SUBJECTS[2]!;
  const chosen = run("chosen", [fast], { count: 1, look: "data" });
  await expect(chosen.made).rejects.toThrow("You speak too fast here for the captions of the data");
  const { shorts } = await run("picked", [fast, fast, fast], { count: 1, look: undefined }).made;
  expect(shorts[0]).toMatchObject({ state: "done", made: "kinetic" });
}, 600_000);

it("says so when nothing can be made", async () => {
  await expect(run("none", []).made).rejects.toThrow(
    /^No short could be finished\. The first one stopped here: .*The captions could not be written\.$/,
  );
  hear.mockResolvedValue([]);
  await expect(run("silent", [], { language: "hi" }).made).rejects.toThrow("no usable words");
  // Twenty seconds of Hindi can be more than Whisper writes in one answer.
  const lengths = hear.mock.calls
    .filter(([, , language]) => language === "hi")
    .map(([, part]) => part.sourceEndMs - part.sourceStartMs);
  expect(Math.max(...lengths)).toBeLessThan(14_000);
}, 120_000);
