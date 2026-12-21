import { expect, it } from "vitest";
import { EditPlan, LOOKS, Transcript, TranscriptGap } from "../../src/footage";
import {
  correctTranscript,
  checkedTranscript,
  groupCaptions,
  toSrt,
  toWebVtt,
  transcriptCoverage,
} from "../../src/captions";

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
  expect(() => checkedTranscript(t, speech)).toThrow(/coverage/);
  const clean = example();
  clean.words[1]!.confidence = 0.1;
  const checked = checkedTranscript(clean, speech);
  expect(checked.words).toHaveLength(10);
  expect(checked.gaps).toEqual([
    expect.objectContaining({ why: "low_confidence", cutStartMs: 400, cutEndMs: 760 }),
  ]);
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
