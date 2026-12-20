import { describe, expect, it } from "vitest";
import { COMPONENT_PROPS, ScenePlan, validateScenePlan, type Scene } from "../src/scene";
import { Script } from "../src/script";

const SOURCE = "https://example.com/report";

const baseScript = Script.parse({
  language: "en",
  styleSlug: "news-in-24-hours",
  workingTitle: "Test story",
  lines: [
    { id: "L1", beat: "hook", text: "First line." },
    { id: "L2", beat: "rundown", text: "Second line." },
    { id: "L3", beat: "sign-off", text: "Third line." },
  ],
  sources: [{ url: SOURCE, title: "Report", publisher: "Example" }],
});

const style = {
  components: ["headline_card", "stat_callout", "kinetic_captions", "code_block", "end_card"] as const,
};

function makePlan(scenes: Partial<Scene>[], styleSlug = "news-in-24-hours"): ScenePlan {
  return ScenePlan.parse({
    styleSlug,
    scenes: scenes.map((scene, index) => ({ id: `S${index + 1}`, ...scene })),
  });
}

describe("Script adversarial checks", () => {
  // BUG: ScriptSource.url and Claim.sourceUrl use `z.url()`, which accepts non-http(s)
  // schemes such as `javascript:` and `file:///`.
  it("rejects non-http(s) source URLs in Script", () => {
    for (const badUrl of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi"]) {
      const parsed = Script.safeParse({
        ...baseScript,
        sources: [{ url: badUrl, title: "Bad", publisher: "Bad" }],
        lines: [
          { ...baseScript.lines[0]!, claims: [{ text: "x", sourceUrl: badUrl }] },
          baseScript.lines[1]!,
          baseScript.lines[2]!,
        ],
      });
      expect(parsed.success, badUrl).toBe(false);
    }
  });

  // BUG: ScriptLine.text, ScriptLine.beat, and Claim.text do not trim, so whitespace-only
  // strings pass schema validation.
  it("rejects whitespace-only script line text", () => {
    const parsed = Script.safeParse({
      ...baseScript,
      lines: [{ id: "L1", beat: "hook", text: "   " }, baseScript.lines[1]!, baseScript.lines[2]!],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("validateScenePlan adversarial checks", () => {
  it("refuses duplicate scene ids", () => {
    const plan = ScenePlan.parse({
      styleSlug: "news-in-24-hours",
      scenes: [
        { id: "S1", component: "headline_card", props: { headline: "A" }, lineIds: ["L1"] },
        { id: "S1", component: "stat_callout", props: { value: "1", label: "x" }, lineIds: ["L2"] },
        { id: "S3", component: "end_card", props: { cta: "Bye" }, lineIds: ["L3"] },
      ],
    });
    const problems = validateScenePlan(plan, baseScript, style);
    expect(problems.some((p) => p.problem.includes("duplicate scene id"))).toBe(true);
  });

  it("refuses more than one end_card even when the last scene is an end_card", () => {
    const plan = makePlan([
      { component: "end_card", props: { cta: "First" }, lineIds: ["L1"] },
      { component: "headline_card", props: { headline: "Mid" }, lineIds: ["L2"] },
      { component: "end_card", props: { cta: "Last" }, lineIds: ["L3"] },
    ]);
    const problems = validateScenePlan(plan, baseScript, style);
    expect(problems.map((p) => p.problem)).toContain("the plan must finish with exactly one end_card");
  });

  it("refuses a single end_card when it is not last", () => {
    const plan = makePlan([
      { component: "headline_card", props: { headline: "Open" }, lineIds: ["L1"] },
      { component: "end_card", props: { cta: "Early" }, lineIds: ["L2"] },
      { component: "kinetic_captions", props: {}, lineIds: ["L3"] },
    ]);
    const problems = validateScenePlan(plan, baseScript, style);
    expect(problems.map((p) => p.problem)).toContain("the plan must finish with exactly one end_card");
  });

  // BUG: validateScenePlan joins `lineIds` with "," before comparing to `expected.join(",")`.
  // Because Scene.lineIds accepts arbitrary strings, ["L1,L2"] collides with ["L1", "L2"].
  it("refuses a comma-joined fake lineId that collides with covered.join(',')", () => {
    const plan = makePlan([
      { component: "headline_card", props: { headline: "Open" }, lineIds: ["L1,L2"] },
      { component: "end_card", props: { cta: "Bye" }, lineIds: ["L3"] },
    ]);
    const problems = validateScenePlan(plan, baseScript, style);
    expect(problems.some((p) => p.problem.includes("cover every script line"))).toBe(true);
  });

  // BUG: COMPONENT_PROPS schemas are not `.strict()`, and validateScenePlan discards
  // `parsed.data`. Unknown props such as invented `layout` or `backgroundVideo` pass
  // validation silently.
  it("refuses unknown layout props injected into a component", () => {
    const plan = makePlan([
      {
        component: "headline_card",
        props: {
          headline: "Open",
          layout: "invented-split-screen",
          backgroundVideo: "https://example.com/stolen.mp4",
        },
        lineIds: ["L1", "L2"],
      },
      { component: "end_card", props: { cta: "Bye" }, lineIds: ["L3"] },
    ]);
    const problems = validateScenePlan(plan, baseScript, style);
    expect(problems.length).toBeGreaterThan(0);
  });

  // BUG: COMPONENT_PROPS.code_block allows whitespace-only code and highlightLines
  // referencing line numbers that do not exist in the snippet.
  it("refuses code_block with whitespace-only code or out-of-range highlightLines", () => {
    expect(
      COMPONENT_PROPS.code_block.safeParse({
        language: "ts",
        code: "   \n  ",
        highlightLines: [],
      }).success,
    ).toBe(false);
    expect(
      COMPONENT_PROPS.code_block.safeParse({
        language: "ts",
        code: "const x = 1;",
        highlightLines: [5],
      }).success,
    ).toBe(false);
  });

  // BUG: COMPONENT_PROPS.bar_chart allows duplicate bar labels and all-zero values
  // (risking divide-by-zero when scaling bars in a renderer).
  it("refuses bar_chart with duplicate labels or all-zero bars", () => {
    expect(
      COMPONENT_PROPS.bar_chart.safeParse({
        title: "Empty",
        bars: [
          { label: "A", value: 0 },
          { label: "A", value: 0 },
        ],
      }).success,
    ).toBe(false);
  });

  // BUG: validateScenePlan does not check kinetic_captions.highlight words exist in
  // the lines covered by that scene, nor does it check plan.styleSlug matches script.styleSlug.
  it("refuses kinetic_captions highlighting words not present in the scene's lines", () => {
    const plan = makePlan([
      {
        component: "kinetic_captions",
        props: { highlight: ["nonexistent"] },
        lineIds: ["L1", "L2"],
      },
      { component: "end_card", props: { cta: "Bye" }, lineIds: ["L3"] },
    ]);
    const problems = validateScenePlan(plan, baseScript, style);
    expect(problems.length).toBeGreaterThan(0);
  });

  it("refuses a scene plan whose styleSlug disagrees with the script's styleSlug", () => {
    const plan = makePlan(
      [
        { component: "headline_card", props: { headline: "Open" }, lineIds: ["L1", "L2"] },
        { component: "end_card", props: { cta: "Bye" }, lineIds: ["L3"] },
      ],
      "explainer-with-charts",
    );
    const problems = validateScenePlan(plan, baseScript, style);
    expect(problems.length).toBeGreaterThan(0);
  });
});
