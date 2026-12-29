import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Transcript, type CutList } from "@studio/core";
import {
  correctedWords,
  keepCorrections,
  keepHeard,
  learnSpellings,
  readSpellings,
  wordLines,
  type Heard,
} from "./words";

let dir: string;
beforeEach(async () => (dir = await mkdtemp(join(tmpdir(), "words-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

/** Half a second for each word, all of one confidence unless `doubt` names another. */
function heardAs(text: string, doubt: Record<string, number> = {}): Heard {
  const words = text.split(" ");
  const transcript = Transcript.parse({
    schemaVersion: 1,
    engine: { name: "fake", model: "fixture", modelSha256: null },
    language: "hinglish",
    cutDurationMs: words.length * 500,
    words: words.map((word, i) => ({
      heard: word,
      roman: word,
      language: "en",
      sourceStartMs: i * 500,
      sourceEndMs: i * 500 + 400,
      cutStartMs: i * 500,
      cutEndMs: i * 500 + 400,
      confidence: doubt[word] ?? 0.9,
    })),
    gaps: [],
  });
  const kept = [
    { sourceStartMs: 0, sourceEndMs: words.length * 500, cutStartMs: 0 },
  ] as CutList["kept"];
  return { sourceSha256: "a", kept, transcript };
}
const shown = async () =>
  (await correctedWords(dir, "hinglish"))!.words.map((w) => w.roman).join(" ");

it("corrects against what was first heard, so a word can go back", async () => {
  await keepHeard(dir, "hinglish", heardAs("I am Pranov."));
  await keepCorrections(dir, "hinglish", ["I", "am", "Pranav."]);
  expect(await shown()).toBe("I am Pranav.");
  await keepCorrections(dir, "hinglish", ["I", "am", "Pranov."]);
  expect(await shown()).toBe("I am Pranov.");
});

it("keeps the last good corrections when a word is missing or holds a space", async () => {
  await keepHeard(dir, "hinglish", heardAs("I am Pranov."));
  await keepCorrections(dir, "hinglish", ["I", "am", "Pranav."]);
  for (const words of [
    ["I", "am"],
    ["I", "am", ""],
    ["I", "am", "Pra nav"],
  ])
    await expect(keepCorrections(dir, "hinglish", words)).rejects.toThrow(/word count/);
  expect(await shown()).toBe("I am Pranav.");
});

it("keeps corrections when the same words are heard again and drops them for other words", async () => {
  await keepHeard(dir, "hinglish", heardAs("I am Pranov."));
  await keepCorrections(dir, "hinglish", ["I", "am", "Pranav."]);
  await keepHeard(dir, "hinglish", heardAs("I am Pranov."));
  expect(await shown()).toBe("I am Pranav.");
  await keepHeard(dir, "hinglish", heardAs("He is Pranov."));
  expect(await shown()).toBe("He is Pranov.");
});

it("breaks words into lines at sentences and marks the doubtful ones", () => {
  const { transcript } = heardAs("Hello friends. Open (Kinodits), now okay", {
    "(Kinodits),": 0.6,
    now: 0.1,
  });
  const lines = wordLines(transcript, transcript);
  expect(lines.map((l) => [l.atMs, l.words.map((w) => w.text).join(" ")])).toEqual([
    [0, "Hello friends"],
    [1000, "Open Kinodits now okay"],
  ]);
  expect(lines[1]!.words.map((w) => w.doubt)).toEqual([null, "unsure", "left_out", null]);
  expect(lines[1]!.words[1]).toMatchObject({ i: 3, before: "(", after: "),", heard: "Kinodits" });
});

it("writes a remembered name right in a later clip, and forgets it when it is written otherwise", async () => {
  const file = join(dir, "spellings.json");
  const { transcript } = heardAs("Pranov, meet pranov");
  await learnSpellings(file, transcript, ["Pranav,", "meet", "pranov"], [0]);
  const spellings = await readSpellings(file);
  expect(spellings).toEqual({ pranov: "Pranav" });

  await keepHeard(dir, "hinglish", heardAs("Ask Pranov."), spellings);
  expect(await shown()).toBe("Ask Pranav.");
  await learnSpellings(file, heardAs("Ask Pranov.").transcript, ["Ask", "Pranov."], []);
  expect(JSON.parse(await readFile(file, "utf8"))).toEqual({});
});
