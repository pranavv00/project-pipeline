import { describe, expect, it } from "vitest";
import { COMPONENT_IDS } from "../src/components";
import {
  COMPONENT_NOTES,
  COMPONENT_PROPS,
  ScenePlan,
  validateScenePlan,
  type Scene,
} from "../src/scene";
import { Script, estimateDurationSec } from "../src/script";
import { timeScenes, type VoiceTrack } from "../src/media";

const SOURCE = "https://example.com/chip-rules";

const script = Script.parse({
  language: "en",
  styleSlug: "news-in-24-hours",
  workingTitle: "Chip rules",
  lines: [
    { id: "L1", beat: "hook", text: "India just changed who can buy its fastest chips." },
    {
      id: "L2",
      beat: "rundown",
      text: "The new rule covers 40 percent of imports.",
      claims: [
        {
          text: "The rule covers 40 percent of imports",
          sourceUrl: SOURCE,
          figure: { label: "Imports covered", value: 40, unit: "%" },
        },
      ],
    },
    { id: "L3", beat: "sign-off", text: "Follow for tomorrow's three stories." },
  ],
  sources: [{ url: SOURCE, title: "Chip rules explained", publisher: "Example News" }],
});

const style = {
  components: ["headline_card", "stat_callout", "kinetic_captions", "end_card"] as const,
};

function plan(scenes: Partial<Scene>[]): ScenePlan {
  return ScenePlan.parse({
    styleSlug: "news-in-24-hours",
    scenes: scenes.map((scene, index) => ({ id: `S${index + 1}`, ...scene })),
  });
}

const good = () =>
  plan([
    {
      component: "headline_card",
      props: { headline: "Who gets the fast chips?" },
      lineIds: ["L1"],
    },
    {
      component: "stat_callout",
      props: { value: "40%", label: "of imports covered" },
      lineIds: ["L2"],
    },
    { component: "end_card", props: { cta: "Follow for tomorrow" }, lineIds: ["L3"] },
  ]);

describe("Script", () => {
  it("accepts a script whose claims all cite a listed source", () => {
    expect(script.lines[1]!.claims).toHaveLength(1);
    expect(script.lines[0]!.claims).toEqual([]);
  });

  it("rejects a claim that cites a URL missing from the sources", () => {
    const result = Script.safeParse({
      ...script,
      lines: [
        ...script.lines.slice(0, 2),
        {
          id: "L3",
          beat: "rundown",
          text: "Prices fell.",
          claims: [{ text: "Prices fell", sourceUrl: "https://elsewhere.example/post" }],
        },
      ],
    });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("not in the script's sources");
  });

  it("rejects a claim with no source at all, and duplicate line ids", () => {
    expect(
      Script.safeParse({
        ...script,
        lines: [{ ...script.lines[0], claims: [{ text: "Unsourced" }] }, ...script.lines.slice(1)],
      }).success,
    ).toBe(false);
    expect(
      Script.safeParse({ ...script, lines: [script.lines[0], script.lines[0], script.lines[2]] })
        .success,
    ).toBe(false);
  });

  it("needs at least three lines", () => {
    expect(Script.safeParse({ ...script, lines: script.lines.slice(0, 2) }).success).toBe(false);
    expect(Script.safeParse(script).success).toBe(true);
  });

  it("refuses a claim whose source is not a web page, even when listed", () => {
    const url = "ftp://example.com/report";
    const lines = [
      { ...script.lines[0]!, claims: [{ text: "x", sourceUrl: url }] },
      ...script.lines.slice(1),
    ];
    const sources = [...script.sources, { url, title: "Report", publisher: "Example" }];
    expect(Script.safeParse({ ...script, lines, sources }).success).toBe(false);
  });

  it("trims text and refuses a blank beat or claim", () => {
    const padded = Script.parse({
      ...script,
      lines: [{ ...script.lines[0]!, text: "  Padded.  " }, ...script.lines.slice(1)],
    });
    expect(padded.lines[0]!.text).toBe("Padded.");
    for (const line of [
      { ...script.lines[0]!, beat: " " },
      { ...script.lines[0]!, claims: [{ text: "\t", sourceUrl: SOURCE }] },
    ]) {
      expect(Script.safeParse({ ...script, lines: [line, ...script.lines.slice(1)] }).success).toBe(
        false,
      );
    }
  });

  it("estimates length from the word count", () => {
    const seconds = estimateDurationSec(script);
    expect(seconds).toBeGreaterThan(7);
    expect(seconds).toBeLessThan(11);
  });
});

describe("the component registry", () => {
  it("has props and a note for each of the 15 components", () => {
    expect(COMPONENT_IDS).toHaveLength(15);
    expect(Object.keys(COMPONENT_PROPS).sort()).toEqual([...COMPONENT_IDS].sort());
    expect(Object.keys(COMPONENT_NOTES).sort()).toEqual([...COMPONENT_IDS].sort());
  });

  it("caps text so it cannot overflow", () => {
    expect(COMPONENT_PROPS.headline_card.safeParse({ headline: "x".repeat(71) }).success).toBe(
      false,
    );
    expect(
      COMPONENT_PROPS.stat_callout.safeParse({ value: "1".repeat(13), label: "y" }).success,
    ).toBe(false);
    expect(
      COMPONENT_PROPS.bullet_list.safeParse({ items: ["a", "b", "c", "d", "e", "f"] }).success,
    ).toBe(false);
  });

  it("refuses a prop no component defines, at any depth", () => {
    expect(
      COMPONENT_PROPS.headline_card.safeParse({ headline: "A", layout: "split" }).success,
    ).toBe(false);
    const bars = [
      { label: "A", value: 1 },
      { label: "B", value: 2 },
    ];
    expect(COMPONENT_PROPS.bar_chart.safeParse({ title: "T", bars }).success).toBe(true);
    expect(
      COMPONENT_PROPS.bar_chart.safeParse({
        title: "T",
        bars: [{ ...bars[0]!, color: "red" }, bars[1]],
      }).success,
    ).toBe(false);
  });

  it("refuses a bar chart with a repeated label, or with every bar at zero", () => {
    const chart = (bars: { label: string; value: number }[]) =>
      COMPONENT_PROPS.bar_chart.safeParse({ title: "T", bars }).success;
    expect(
      chart([
        { label: "A", value: 1 },
        { label: "a", value: 2 },
      ]),
    ).toBe(false);
    expect(
      chart([
        { label: "A", value: 0 },
        { label: "B", value: 0 },
      ]),
    ).toBe(false);
    expect(
      chart([
        { label: "A", value: 0 },
        { label: "B", value: 3 },
      ]),
    ).toBe(true);
  });

  it("highlights only lines a code block has", () => {
    const block = (highlightLines: number[]) =>
      COMPONENT_PROPS.code_block.safeParse({ language: "ts", code: "a\nb", highlightLines })
        .success;
    expect(block([2])).toBe(true);
    expect(block([3])).toBe(false);
  });

  it("requires a line chart to have one value per label", () => {
    const chart = { title: "Users", xLabels: ["2024", "2025", "2026"] };
    expect(
      COMPONENT_PROPS.line_chart.safeParse({ ...chart, series: [{ name: "A", values: [1, 2, 3] }] })
        .success,
    ).toBe(true);
    expect(
      COMPONENT_PROPS.line_chart.safeParse({ ...chart, series: [{ name: "A", values: [1, 2] }] })
        .success,
    ).toBe(false);
  });
});

describe("validateScenePlan", () => {
  it("passes a plan that uses the style's components and covers every line", () => {
    expect(validateScenePlan(good(), script, style)).toEqual([]);
  });

  it("refuses a component the style does not allow", () => {
    const bad = good();
    bad.scenes[1] = {
      ...bad.scenes[1]!,
      component: "bar_chart",
      props: {
        title: "Imports",
        bars: [
          { label: "A", value: 1 },
          { label: "B", value: 2 },
        ],
      },
    };
    const problems = validateScenePlan(bad, script, style);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ sceneId: "S2" });
    expect(problems[0]!.problem).toContain("bar_chart is not in this style");
  });

  it("refuses props that do not fit the component", () => {
    const bad = good();
    bad.scenes[1] = { ...bad.scenes[1]!, props: { value: "40%", layout: "three-column" } };
    const problems = validateScenePlan(bad, script, style);
    expect(problems.map((p) => p.problem).join(" ")).toContain("stat_callout props, label");
  });

  it("refuses a plan that skips, repeats or reorders lines", () => {
    for (const lineIds of [
      [["L1"], ["L3"], ["L2"]],
      [["L1"], ["L1"], ["L3"]],
      [["L1"], ["L2"], ["L2"]],
    ]) {
      const bad = good();
      bad.scenes.forEach((scene, index) => (scene.lineIds = lineIds[index]!));
      expect(
        validateScenePlan(bad, script, style).some((p) =>
          p.problem.includes("cover every script line"),
        ),
      ).toBe(true);
    }
  });

  it("refuses the same component three times in a row", () => {
    const four = Script.parse({
      ...script,
      lines: [
        script.lines[0],
        script.lines[1],
        { id: "L3", beat: "rundown", text: "A second story." },
        { id: "L4", beat: "rundown", text: "A third story." },
        { id: "L5", beat: "sign-off", text: "Follow for more." },
      ],
    });
    const repeated = plan([
      { component: "kinetic_captions", props: {}, lineIds: ["L1"] },
      { component: "kinetic_captions", props: {}, lineIds: ["L2"] },
      { component: "kinetic_captions", props: {}, lineIds: ["L3"] },
      { component: "headline_card", props: { headline: "Third" }, lineIds: ["L4"] },
      { component: "end_card", props: { cta: "Follow" }, lineIds: ["L5"] },
    ]);
    const problems = validateScenePlan(repeated, four, style);
    expect(problems).toEqual([
      { sceneId: "S3", problem: "kinetic_captions is used more than 2 times in a row" },
    ]);
  });

  it("lets kinetic captions highlight words the scene speaks", () => {
    const ok = good();
    ok.scenes[0] = {
      ...ok.scenes[0]!,
      component: "kinetic_captions",
      props: { highlight: ["Fastest chips", "india"] },
    };
    expect(validateScenePlan(ok, script, style)).toEqual([]);
    // L2's words do not count for a scene that speaks only L1.
    ok.scenes[0]!.props = { highlight: ["imports"] };
    expect(validateScenePlan(ok, script, style)).toHaveLength(1);
  });

  it("requires exactly one end card, in last place", () => {
    const noEnd = good();
    noEnd.scenes[2] = { ...noEnd.scenes[2]!, component: "kinetic_captions", props: {} };
    expect(validateScenePlan(noEnd, script, style).map((p) => p.problem)).toContain(
      "the plan must finish with exactly one end_card",
    );
  });
});

describe("timeScenes", () => {
  const voice: VoiceTrack = {
    provider: "fake",
    voiceId: "demo-en",
    audioKey: "videos/x/voice/v1/track.wav",
    durationMs: 9_600,
    lines: [
      { lineId: "L1", startMs: 200, endMs: 3_000, spokenText: "", words: [], captions: [] },
      { lineId: "L2", startMs: 3_250, endMs: 6_400, spokenText: "", words: [], captions: [] },
      { lineId: "L3", startMs: 6_650, endMs: 9_000, spokenText: "", words: [], captions: [] },
    ],
  };

  it("starts each scene with its first line and leaves no gap between scenes", () => {
    const timed = timeScenes(good(), voice);
    expect(timed.map((s) => [s.id, s.startMs, s.endMs])).toEqual([
      ["S1", 0, 3_250],
      ["S2", 3_250, 6_650],
      ["S3", 6_650, 9_600],
    ]);
  });

  it("lets one scene span several lines", () => {
    const two = plan([
      {
        component: "headline_card",
        props: { headline: "Who gets the fast chips?" },
        lineIds: ["L1", "L2"],
      },
      { component: "end_card", props: { cta: "Follow for tomorrow" }, lineIds: ["L3"] },
    ]);
    expect(timeScenes(two, voice).map((s) => [s.startMs, s.endMs])).toEqual([
      [0, 6_650],
      [6_650, 9_600],
    ]);
  });

  it("refuses a plan that speaks a line the voice track lacks", () => {
    const missing = { ...voice, lines: voice.lines.slice(0, 2) };
    expect(() => timeScenes(good(), missing)).toThrow(/line L3/);
  });
});
