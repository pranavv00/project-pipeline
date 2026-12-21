import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkCoverage, CutList, speechStretches, Transcript } from "@studio/core";
import { temporary } from "../../src/ffmpeg/run";
import { FakeTranscriber, type TranscriptionReport } from "../../src/transcribe";
import { verifyModel } from "../../src/transcribe/model";
import { NoWordsHeardError } from "../../src/transcribe/transcript";
import { parseWhisper, transcribeWindows, whisperArgs } from "../../src/transcribe/whisper";

function request(cutFile: string, duration = 1000) {
  const cutList = CutList.parse({
    schemaVersion: 1,
    sourceSha256: "a".repeat(64),
    sourceDurationMs: duration + 500,
    cutDurationMs: duration,
    settings: {
      silenceThresholdDb: -32,
      minSilenceMs: 450,
      padMs: 0,
      minKeepMs: 250,
      joinFadeMs: 0,
    },
    kept: [
      { sourceStartMs: 0, sourceEndMs: 500, cutStartMs: 0 },
      { sourceStartMs: 1000, sourceEndMs: duration + 500, cutStartMs: 500 },
    ],
    removed: [{ sourceStartMs: 500, sourceEndMs: 1000, why: "silence" }],
    verified: null,
  });
  return { cutFile, cutList, language: "hinglish" as const };
}

const words = [
  { heard: "क्या", cutStartMs: 0, cutEndMs: 300, confidence: 0.95 },
  { heard: "AI", cutStartMs: 300, cutEndMs: 600, confidence: 0.91 },
  { heard: "है", cutStartMs: 600, cutEndMs: 1000, confidence: 0.92 },
];

it("replays by cut digest, clamps one join, and refuses unknown cuts and bad models", async () => {
  await temporary(async (dir) => {
    const file = join(dir, "clip"),
      fixture = join(dir, "fixture.json");
    await writeFile(file, "abc");
    await writeFile(
      fixture,
      JSON.stringify({ ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad: words }),
    );
    const reports: TranscriptionReport[] = [];
    const fake = new FakeTranscriber(fixture, (r) => reports.push(r));
    const t = Transcript.parse(await fake.transcribe(request(file)));
    expect(t.words.map((w) => w.roman)).toEqual(["kya", "AI", "hai"]);
    expect(t.words[1]).toMatchObject({
      cutStartMs: 300,
      sourceStartMs: 300,
      sourceEndMs: 500,
      cutEndMs: 500,
    });
    expect(t.words[2]).toMatchObject({ cutStartMs: 600, sourceStartMs: 1100 });
    expect(reports).toEqual([{ clampedWords: 1, coverage: 0.9, findings: [] }]);
    await writeFile(file, "xyz");
    await expect(fake.transcribe(request(file))).rejects.toThrow(/No transcript fixture/);
    await expect(verifyModel(file)).rejects.toThrow(/SHA-256 mismatch.*WHISPER_MODEL/);
    await expect(verifyModel(join(dir, "missing"))).rejects.toThrow(/Missing.*WHISPER_MODEL/);
  });
});

it("pins language, context, deterministic decoding and word JSON flags", () => {
  for (const language of ["hi", "hinglish", "en"] as const) {
    expect(whisperArgs("model", "clip", "out", language)).toEqual([
      "-m",
      "model",
      "-f",
      "clip",
      "-l",
      language === "en" ? "en" : "hi",
      "-mc",
      "0",
      "-t",
      "4",
      "-nf",
      "-np",
      "-ojf",
      "-of",
      "out",
      "-ml",
      "1",
      "-sow",
    ]);
  }
});

it("the sentence pass asks for 70-character segments and the kit's entropy threshold", () => {
  expect(whisperArgs("model", "clip", "out", "hinglish", true)).toEqual([
    "-m",
    "model",
    "-f",
    "clip",
    "-l",
    "hi",
    "-mc",
    "0",
    "-t",
    "4",
    "-nf",
    "-np",
    "-ojf",
    "-of",
    "out",
    "-ml",
    "70",
    "-sow",
    "-et",
    "2.2",
  ]);
});

it("reads recorded full JSON and ignores special tokens in multi-token confidence", async () => {
  // Local meSpeak en-us at 135 wpm, 16 kHz mono, large-v3-turbo -l en -ml 1 -sow -ojf.
  const output = parseWhisper(await readFile(join(import.meta.dirname, "whisper.json"), "utf8"));
  expect(output.map((w) => w.heard).join(" ")).toBe("The quick brown fox jumps over the lazy dog.");
  expect(output[0]).toEqual({ heard: "The", confidence: 0.811847, cutStartMs: 10, cutEndMs: 270 });
  expect(output.at(-1)?.confidence).toBeCloseTo((0.993976 + 0.796839) / 2, 6);
});

it("reads a recorded Hindi output and spells it the house way", async () => {
  const parsed = parseWhisper(await readFile(join(import.meta.dirname, "whisper-hi.json"), "utf8"));
  const cutList = CutList.parse({
    schemaVersion: 1,
    sourceSha256: "a".repeat(64),
    sourceDurationMs: 4000,
    cutDurationMs: 4000,
    settings: {
      silenceThresholdDb: -32,
      minSilenceMs: 450,
      padMs: 0,
      minKeepMs: 250,
      joinFadeMs: 0,
    },
    kept: [{ sourceStartMs: 0, sourceEndMs: 4000, cutStartMs: 0 }],
    removed: [],
    verified: null,
  });
  const t = Transcript.parse(
    await transcribeWindows({ cutFile: "cut", cutList, language: "hinglish" }, [], () =>
      Promise.resolve(parsed),
    ),
  );
  const romans = t.words.map((w) => w.roman);
  const expected = ["kya", "hain", "baare", "mein", "nahi"];
  expect(romans).toEqual(expect.arrayContaining(expected));
  const indices = expected.map((word) => romans.indexOf(word));
  expect(indices).toEqual([...indices].sort((a, b) => a - b));
  expect(romans.every((word) => !/[\u0900-\u097F]/u.test(word))).toBe(true);
  expect(t.words.find((w) => w.heard === "क्या")?.language).toBe("hi");
  for (const word of t.words.filter((w) => /^\d+$/u.test(w.heard))) {
    expect(word.language).toBe("other");
  }
  expect(t.words[0]?.heard).toBe("क्या");
  expect(t.words.every((w) => /[\u0900-\u097F]/u.test(w.heard) || /^\d+$/u.test(w.heard))).toBe(
    true,
  );
});

it("raises a sparse window once, and refuses an unresolved cue-only edit", async () => {
  const attempts: boolean[] = [];
  const t = await transcribeWindows(request("cut"), [], (_start, _length, boost) => {
    attempts.push(boost);
    return Promise.resolve(boost ? words : []);
  });
  expect(attempts).toEqual([false, true]);
  expect(t.words).toHaveLength(3);
  const reports: TranscriptionReport[] = [];
  await expect(
    transcribeWindows(
      request("cut"),
      [{ cutStartMs: 0, cutEndMs: 900 }],
      () => Promise.resolve([]),
      (r) => reports.push(r),
    ),
  ).rejects.toThrow(NoWordsHeardError);
  expect(reports[0]?.findings[0]?.why).toBe("cue_only");
});

it("returns a sparse transcript, and checkCoverage refuses it", async () => {
  const req = request("cut");
  const t = await transcribeWindows(req, [], () => Promise.resolve([words[0]!]));
  expect(t.words).toHaveLength(1);
  expect(t.gaps).toEqual([{ cutStartMs: 500, cutEndMs: 1000, why: "no_words" }]);
  expect(checkCoverage(t, speechStretches(req.cutList))).toMatchObject({
    ok: false,
    coverage: 0.3,
  });
});

it("drops a failed loop after retry without duplicating the preceding window's context", async () => {
  const attempts: number[] = [];
  const t = await transcribeWindows(request("cut", 14000), [], (start) => {
    attempts.push(start);
    return Promise.resolve(
      Array.from({ length: start ? 8 : 25 }, (_, i) => ({
        heard: start ? "stuck" : String(i),
        confidence: 0.95,
        cutStartMs: i * (start ? 250 : 500),
        cutEndMs: (i + 1) * (start ? 250 : 500),
      })),
    );
  });
  expect(attempts).toEqual([0, 12000, 12000]);
  expect(t.words).toHaveLength(24);
  expect(t.gaps).toEqual([{ cutStartMs: 12000, cutEndMs: 14000, why: "repetition" }]);
});
