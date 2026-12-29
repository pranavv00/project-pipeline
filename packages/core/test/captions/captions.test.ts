import { expect, it } from "vitest";
import { CutList, EditPlan, LOOKS, Transcript, TranscriptGap } from "../../src/footage";
import {
  captionSpelling,
  checkCoverage,
  correctTranscript,
  groupCaptions,
  speechStretches,
  toSrt,
  toWebVtt,
  transcriptCoverage,
} from "../../src/captions";
import { analyseSpeech } from "../../src/meaning";

function example(text = "is question ke baare mein aap kya sochte hain? ab bolo.") {
  const tokens = text.split(" ");
  return Transcript.parse({
    schemaVersion: 1,
    engine: { name: "fake", model: "fixture", modelSha256: null },
    language: "hinglish",
    cutDurationMs: tokens.length * 400,
    gaps: [],
    words: tokens.map((roman, i) => ({
      roman,
      heard: roman,
      language: "hi",
      confidence: 0.91,
      sourceStartMs: i * 400,
      cutStartMs: i * 400,
      sourceEndMs: i * 400 + 360,
      cutEndMs: i * 400 + 360,
    })),
  });
}

it("turns each kept range into one speech stretch on the edit clock", () => {
  const cut = CutList.parse({
    schemaVersion: 1,
    sourceSha256: "b".repeat(64),
    sourceDurationMs: 1500,
    cutDurationMs: 1000,
    settings: {
      silenceThresholdDb: -32,
      minSilenceMs: 450,
      padMs: 0,
      minKeepMs: 250,
      joinFadeMs: 0,
    },
    kept: [
      { sourceStartMs: 0, sourceEndMs: 500, cutStartMs: 0 },
      { sourceStartMs: 1000, sourceEndMs: 1500, cutStartMs: 500 },
    ],
    removed: [{ sourceStartMs: 500, sourceEndMs: 1000, why: "silence" }],
    verified: null,
  });
  expect(speechStretches(cut)).toEqual([
    { cutStartMs: 0, cutEndMs: 500 },
    { cutStartMs: 500, cutEndMs: 1000 },
  ]);
});

it("distinguishes speech holes from untimed cues, removes weak evidence, and refuses a sparse edit", () => {
  const t = example();
  const speech = [{ cutStartMs: 0, cutEndMs: t.cutDurationMs }];
  t.words.splice(3, 1);
  t.words[0]!.confidence = 0.1;
  const { coverage, findings } = transcriptCoverage(t, speech);
  expect(coverage).toBeCloseTo((9 * 360) / 4400);
  expect(findings.map((g) => g.why)).toEqual(["low_confidence", "no_words"]);
  expect(
    transcriptCoverage(t, speech, [{ cutStartMs: 1200, cutEndMs: 1560 }]).findings[1]?.why,
  ).toBe("cue_only");
  const refused = checkCoverage(t, speech);
  expect(refused.ok).toBe(false);
  if (!refused.ok) expect(refused.reason).toMatch(/cover/);
  const clean = example();
  clean.words[1]!.confidence = 0.1;
  const checked = checkCoverage(clean, speech);
  if (!checked.ok) throw new Error(checked.reason);
  expect(checked.transcript.words).toHaveLength(10);
  expect(checked.transcript.gaps).toEqual([
    expect.objectContaining({ why: "low_confidence", cutStartMs: 400, cutEndMs: 760 }),
  ]);
});

it("checkCoverage gives the same answer when run again on its own output", () => {
  const t = example();
  t.words[1]!.confidence = 0.1;
  const speech = [{ cutStartMs: 0, cutEndMs: t.cutDurationMs }];
  const first = checkCoverage(t, speech);
  if (!first.ok) throw new Error(first.reason);
  expect(checkCoverage(first.transcript, speech)).toEqual(first);
});

it("checkCoverage refuses a transcript whose every word is untrusted", () => {
  const t = example("ek do teen");
  for (const w of t.words) w.confidence = 0.1;
  expect(checkCoverage(t, [{ cutStartMs: 0, cutEndMs: t.cutDurationMs }])).toMatchObject({
    ok: false,
    coverage: 0,
  });
});

it("finds a lost 25 seconds and rejects looping words or phrases", () => {
  const t = example();
  const start = t.cutDurationMs;
  t.cutDurationMs += 25000;
  expect(
    transcriptCoverage(t, [{ cutStartMs: start, cutEndMs: t.cutDurationMs }]).findings[0]?.why,
  ).toBe("no_words");
  for (const text of ["a b a a a a a a", "a b a b a b a b"]) {
    const loop = example(text);
    const result = transcriptCoverage(loop, [{ cutStartMs: 0, cutEndMs: loop.cutDurationMs }]);
    expect(result.findings[0]?.why).toBe("repetition");
    expect(result.words).toEqual([]);
  }
});

it("corrects display text without rewriting evidence or moving either clock", () => {
  const t = example("hi he me");
  const corrected = correctTranscript(t, ["nhi", "he", "me"]);
  expect(corrected.words[0]).toEqual({ ...t.words[0], roman: "nahi", corrected: true });
  expect(corrected.words.slice(1)).toEqual(t.words.slice(1));
  expect(() => correctTranscript(t, ["one"])).toThrow(/word count/);
  expect(() => correctTranscript(t, ["two words", "he", "me"])).toThrow(/word count/);
});

it("reads a corrected figure and subject from the correction, not from what was heard", () => {
  const t = example("save 40 percent money today");
  const { beats } = analyseSpeech(correctTranscript(t, ["save", "14", "percent", "mani", "today"]));
  expect(beats[0]!.numbers).toMatchObject([{ value: 14 }]);
  expect(beats[0]!.concepts.map((c) => c.name)).not.toContain("money");
  expect(analyseSpeech(t).beats[0]!.concepts.map((c) => c.name)).toContain("money");
});

it("a correction typed in Devanagari is shown in Roman", () => {
  const t = example("hi he me");
  const corrected = correctTranscript(t, ["नहीं", "he", "me"]);
  expect(corrected.words[0]).toEqual({
    ...t.words[0],
    roman: "nahi",
    heard: "hi",
    corrected: true,
    sourceStartMs: t.words[0]!.sourceStartMs,
    sourceEndMs: t.words[0]!.sourceEndMs,
    cutStartMs: t.words[0]!.cutStartMs,
    cutEndMs: t.words[0]!.cutEndMs,
  });
  expect(corrected.words.slice(1)).toEqual(t.words.slice(1));
});

it.each(Object.entries(LOOKS))("groups %s for a validated plan", (id, look) => {
  const t = example(),
    rules = look.captions;
  const captions = groupCaptions(t, rules);
  const duration = t.cutDurationMs;
  EditPlan.parse({
    schemaVersion: 1,
    clipSha256: "a".repeat(64),
    transcript: t,
    captions,
    cut: {
      schemaVersion: 1,
      sourceSha256: "b".repeat(64),
      sourceDurationMs: duration,
      cutDurationMs: duration,
      settings: {
        silenceThresholdDb: -32,
        minSilenceMs: 450,
        padMs: 0,
        minKeepMs: 250,
        joinFadeMs: 0,
      },
      kept: [{ sourceStartMs: 0, sourceEndMs: duration, cutStartMs: 0 }],
      removed: [],
      verified: null,
    },
    aspects: ["9:16"],
    framing: [
      {
        schemaVersion: 1,
        aspect: "9:16",
        detector: "face",
        confidence: 0.9,
        sourceWidth: 1080,
        sourceHeight: 1920,
        keys: [
          {
            sourceMs: 0,
            crop: { left: 0, top: 0, right: 1, bottom: 1 },
            face: { left: 0.3, top: 0.2, right: 0.7, bottom: 0.5 },
          },
        ],
      },
    ],
    beats: [
      {
        id: "B1",
        words: { first: 0, last: t.words.length - 1 },
        kinds: ["question"],
        emphasis: null,
      },
    ],
    hook: {
      candidates: [
        {
          sourceStartMs: 0,
          sourceEndMs: duration,
          firstWords: "is question",
          scores: { strength: 1, standalone: 1, payoff: 1, delivery: 1 },
          total: 1,
          reasons: ["question"],
        },
      ],
      chosen: 0,
      title: null,
      firstCutMs: null,
    },
    look: { id, how: "operator", rule: "operator", reason: "selected" },
    decisions: [{ stage: "look", subject: "look", choice: id, reason: "selected", rejected: [] }],
  });
  if (rules.mode === "typography") return expect(captions.groups).toEqual([]);
  let next = 0;
  for (const {
    words: { first, last },
    startMs,
  } of captions.groups) {
    expect(first).toBe(next);
    expect(startMs).toBe(Math.max(0, first * 400 - rules.leadMs));
    expect([2, 3]).not.toContain(last);
    expect(last - first + 1).toBeLessThanOrEqual(rules.maxWords);
    expect(last - first + 1).toBeGreaterThanOrEqual(rules.minWords);
    expect(
      t.words
        .slice(first, last + 1)
        .map((w) => w.roman)
        .join(" ").length,
    ).toBeLessThanOrEqual(rules.maxChars);
    next = last + 1;
  }
  expect(next).toBe(t.words.length);
  expect(captions.groups.at(-1)?.endMs).toBe(duration);
});

it("respects pauses, sentence ends and gaps and keeps a short tail readable", () => {
  const t = example("hello. how are you my friend");
  t.words.splice(2, 2);
  t.gaps = [TranscriptGap.parse({ cutStartMs: 760, cutEndMs: 1600, why: "cue_only" })];
  const groups = groupCaptions(t, LOOKS.minimal.captions).groups;
  expect(groups.map((g) => g.words)).toEqual([
    { first: 0, last: 0 },
    { first: 1, last: 1 },
    { first: 2, last: 3 },
  ]);
  expect(groups[1]?.endMs).toBe(760);
  expect(groups[2]?.startMs).toBe(1600);
  expect(
    groupCaptions(example("one two three four"), LOOKS.yellow.captions).groups.map((g) => g.words),
  ).toEqual([
    { first: 0, last: 1 },
    { first: 2, last: 3 },
  ]);
});

it("never starts a group on a postposition", () => {
  const t = example("main kal ghar se aaya aur maine unko yeh baat kahi");
  const postpositions = ["se", "ko", "mein", "par", "tak", "ne", "ka", "ki"];
  for (const rules of [LOOKS.yellow.captions, LOOKS.minimal.captions]) {
    const { groups } = groupCaptions(t, rules);
    for (const group of groups) {
      expect(postpositions).not.toContain(t.words[group.words.first]?.roman);
    }
  }
});

it("breaks at a pause of 450 ms", () => {
  const base = example("ek do teen chaar");
  const t = Transcript.parse({
    ...base,
    cutDurationMs: base.cutDurationMs + 500,
    words: base.words.map((w, i) =>
      i >= 2
        ? {
            ...w,
            cutStartMs: w.cutStartMs + 500,
            cutEndMs: w.cutEndMs + 500,
            sourceStartMs: w.sourceStartMs + 500,
            sourceEndMs: w.sourceEndMs + 500,
          }
        : w,
    ),
  });
  const { groups } = groupCaptions(t, LOOKS.minimal.captions);
  for (const { words } of groups) {
    expect(words.first <= 1 && words.last >= 2).toBe(false);
  }
});

it("the last group stops where an unheard stretch begins", () => {
  const base = example("ab bolo");
  const withGap = Transcript.parse({
    ...base,
    cutDurationMs: 1800,
    gaps: [{ cutStartMs: 800, cutEndMs: 1800, why: "no_words" }],
  });
  expect(groupCaptions(withGap, LOOKS.minimal.captions).groups.at(-1)?.endMs).toBe(800);
  expect(groupCaptions(base, LOOKS.minimal.captions).groups.at(-1)?.endMs).toBe(800);
});

function parse(text: string) {
  const blocks = text.trim().split("\n\n");
  if (blocks[0] === "WEBVTT") blocks.shift();
  return blocks.map((block) => {
    const lines = block.split("\n");
    if (/^\d+$/u.test(lines[0]!)) lines.shift();
    const times = lines
      .shift()!
      .split(" --> ")
      .map((time) => {
        const [h, m, s, ms] = time.split(/[:,.]/u).map(Number);
        return h! * 3600000 + m! * 60000 + s! * 1000 + ms!;
      });
    expect(lines.length).toBeLessThanOrEqual(2);
    expect(lines.every((line) => line.length <= 42)).toBe(true);
    return { times, lines };
  });
}

it("round trips identical Roman SRT and VTT cues without spanning a gap", () => {
  const t = example("aap kya sochte hain " + "longword ".repeat(15) + "today?");
  t.words[0]!.heard = "आप";
  t.words.splice(3, 1);
  t.gaps = [TranscriptGap.parse({ cutStartMs: 1200, cutEndMs: 1560, why: "no_words" })];
  const cues = parse(toSrt(t));
  expect(toWebVtt(t)).toMatch(/^WEBVTT\n\n/u);
  expect(cues).toEqual(parse(toWebVtt(t)));
  expect(cues[0]).toEqual({ times: [0, 1160], lines: ["aap kya sochte"] });
  expect(cues[1]?.times[0]).toBe(1600);
  expect(cues.flatMap((c) => c.lines).join(" ")).toBe(t.words.map((w) => w.roman).join(" "));
});

it("no cue is longer than two lines of 42 characters", () => {
  const text =
    "aaj hum baat karenge ki AI kaise kaam karta hai aur kyun yeh itna zaroori hai sabke liye har din har jagah bina ruke chalta rehta hai sach mein bahut";
  const t = example(text);
  for (const output of [toSrt(t), toWebVtt(t)]) {
    const cues = parse(output);
    expect(cues.length).toBeGreaterThan(0);
    for (const [i, cue] of cues.entries()) {
      expect(cue.lines.length).toBeGreaterThanOrEqual(1);
      expect(cue.lines.length).toBeLessThanOrEqual(2);
      expect(cue.lines.every((line) => line.length <= 42)).toBe(true);
      if (i > 0) expect(cue.times[0]!).toBeGreaterThanOrEqual(cues[i - 1]!.times[1]!);
    }
    expect(cues.flatMap((c) => c.lines).join(" ")).toBe(text);
  }
});

it("capitalises the standalone English pronoun, preserving punctuation and other words", () => {
  expect(
    "if i told you"
      .split(" ")
      .map((word) => captionSpelling(word, "en"))
      .join(" "),
  ).toBe("if I told you");
  expect(captionSpelling("i,", "en")).toBe("I,");
  expect(captionSpelling("inside", "en")).toBe("inside");
});
