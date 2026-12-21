import { expect, it } from "vitest";
import {
  Chapter,
  Script,
  LookPack,
  filmPlan,
  ScenePlan,
  VoiceTrack,
  timeScenes,
  validateFilm,
  validateScenePlan,
  PARTS,
  chapterTitle,
  COMPONENT_IDS,
} from "../src";
const chapter = Chapter.parse({
  id: "C1",
  kind: "chapter",
  number: 1,
  title: "Reckoning",
  years: { from: 1703, to: 1854 },
  look: "engraving",
  mood: "wonder",
});
const ruler = { from: 1600, to: 2024 };
const url = "https://example.org";
const script = Script.parse({
  language: "en",
  styleSlug: "proof",
  workingTitle: "A",
  chapters: [
    chapter,
    { id: "C2", kind: "credits", title: "Sources", look: "engraving", mood: "neutral" },
  ],
  sources: [{ url, publisher: "Press", title: "Source" }],
  lines: [1, 2, 3].map((i) => ({
    id: "L" + i,
    chapterId: "C1",
    beat: "body",
    text: "Go now now.",
    claims: [{ text: "1703 and 1854", sourceUrl: url }],
  })),
});
const plan = ScenePlan.parse({
  styleSlug: "proof",
  scenes: [
    { id: "S1", component: "chapter_title", props: chapterTitle(chapter, ruler), lineIds: ["L1"] },
    {
      id: "S2",
      component: "typewriter_page",
      props: { text: "Ada" },
      lineIds: ["L2", "L3"],
      anchors: [{ word: "now", occurrence: 2, lineId: "L3", action: "type" }],
    },
  ],
});
const voice = VoiceTrack.parse({
  durationMs: 9000,
  provider: "fake",
  audioKey: "a",
  voiceId: "v",
  lines: script.lines.map((l, i) => ({
    lineId: l.id,
    startMs: i * 3000,
    endMs: i * 3000 + 2900,
    spokenText: l.text,
    captions: [],
    words: l.text
      .split(" ")
      .map((text, j) => ({ text, startMs: i * 3000 + j * 500, endMs: i * 3000 + j * 500 + 400 })),
  })),
});
it("keeps implicit scripts and default timing", () => {
  const short = Script.parse({
    ...script,
    chapters: undefined,
    lines: script.lines.map((l) => ({ ...l, chapterId: undefined })),
  });
  expect(validateFilm(short, ruler)).toEqual([]);
  const legacyInput = {
    styleSlug: short.styleSlug,
    scenes: [
      {
        id: "S1",
        component: "headline_card",
        props: { headline: "Reckoning" },
        lineIds: ["L1", "L2"],
        transition: "cut",
      },
      {
        id: "S2",
        component: "end_card",
        props: { cta: "Read more" },
        lineIds: ["L3"],
        transition: "cut",
      },
    ],
  };
  const legacyPlan = ScenePlan.parse(legacyInput);
  expect(legacyPlan).toEqual(legacyInput);
  expect(validateScenePlan(legacyPlan, short, { components: COMPONENT_IDS })).toEqual([]);
  expect(timeScenes(legacyPlan, voice).map(({ startMs, endMs }) => [startMs, endMs])).toEqual([
    [0, 6000],
    [6000, 9000],
  ]);
  expect(voice.timing).toBe("model");
  expect(timeScenes(legacyPlan, voice)[0]!.actions).toEqual([]);
});
it("anchors repeated words in scene time and strikes keys on that clock", () => {
  const actions = timeScenes(plan, voice)[1]!.actions!;
  expect(actions).toEqual([{ action: "type", atMs: 4000 }]);
  expect(
    PARTS.typewriter_page.cues({ text: "Ada", msPerKey: 50 }, actions).map((c) => c.atMs),
  ).toEqual([4000, 4050, 4100]);
  const engraving = LookPack.parse({
    id: "engraving",
    label: "Engraving",
    tokens: {},
    texture: {
      ground: "paper",
      grain: 0,
      dust: 0,
      scratches: 0,
      vignette: 0,
      scanlines: 0,
      drift: "none",
    },
    illustrationLabel: true,
    transitions: ["cut"],
    score: "baroque_pluck",
  });
  const [first] = filmPlan(script, plan, voice, { engraving }).chapters;
  expect(first?.cues.filter(({ name }) => name === "type_key")).toEqual(
    [7000, 7055, 7110].map((atMs) => ({ name: "type_key", atMs, chapterId: "C1", sceneId: "S2" })),
  );
  const bad = structuredClone(plan);
  bad.scenes[1]!.anchors![0]!.word = "absent";
  expect(() => timeScenes(bad, voice)).toThrow(/absent/);
  expect(validateScenePlan(bad, script, { components: COMPONENT_IDS })[0]?.problem).toMatch(
    /absent/,
  );
});
it("checks order, allowed looks, claims, titles and ruler bounds", () => {
  expect(validateFilm(script, ruler, plan)).toEqual([]);
  expect(
    validateFilm({ ...script, chapters: script.chapters!.toReversed() }, ruler)[0]?.problem,
  ).toMatch(/Order/);
  expect(
    validateFilm(
      { ...script, chapters: [{ ...chapter, look: "missing" as never }, script.chapters![1]!] },
      ruler,
    )[0]?.problem,
  ).toMatch(/look/);
  expect(validateFilm(script, { ...ruler, to: 1800 })[0]?.problem).toMatch(/ruler/);
  expect(
    validateFilm({ ...script, lines: script.lines.map((l) => ({ ...l, claims: [] })) }, ruler),
  ).toHaveLength(2);
});

it("anchors a word within a caption grouping an amount and its unit", () => {
  const groupedVoice = structuredClone(voice);
  const line = groupedVoice.lines[2]!;
  line.spokenText = "twelve crore rupees";
  line.words = ["twelve", "crore", "rupees"].map((text, i) => ({
    text,
    startMs: 6000 + i * 500,
    endMs: 6300 + i * 500,
  }));
  line.captions = [{ text: "₹12 crore", startMs: 6000, endMs: 7300, highlight: true }];
  const groupedPlan = structuredClone(plan);
  groupedPlan.scenes[1]!.anchors = [
    { lineId: line.lineId, word: "crore", occurrence: 1, action: "type" },
  ];
  expect(timeScenes(groupedPlan, groupedVoice)[1]!.actions).toEqual([
    { action: "type", atMs: 3500 },
  ]);
});
