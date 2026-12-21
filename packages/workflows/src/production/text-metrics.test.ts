import { describe, expect, it } from "vitest";
import { checkSceneText } from "@studio/agents";
import { RENDER_FPS, RenderInput, type AspectRatio, type TimedScene } from "@studio/core";
import { sampleVoicedLine } from "../../../render/src/samples";
import { loadTokens } from "../../../render/src/tokens";
import { sceneTextMetrics } from "../../../render/src/text-metrics";

// The two scenes the operator test found in a video the frame check had passed
// (docs/audits/operator-test.md, defect 3): scene-1.png and scene-10.png.
const CUT_HEADLINE = "Testing Hindi support in — Would this change how you work tomorrow?";
const LONG_WORD_LINE = "Try it again with a patchy connection on the train.";

function input(aspect: AspectRatio, scenes: Omit<TimedScene, "startMs" | "endMs">[]) {
  const lines = scenes.map((scene, i) =>
    sampleVoicedLine(
      scene.lineIds[0]!,
      i ? LONG_WORD_LINE : CUT_HEADLINE,
      i * 3000,
      i * 3000 + 2800,
    ),
  );
  return RenderInput.parse({
    aspect,
    fps: RENDER_FPS,
    durationMs: scenes.length * 3000,
    language: "en",
    tokens: loadTokens("demo"),
    captionStyle: "word_by_word",
    lines,
    scenes: scenes.map((scene, i) => ({ ...scene, startMs: i * 3000, endMs: (i + 1) * 3000 })),
  });
}

describe("the rule-based frame check", () => {
  it("fails a headline cut off mid-phrase and a caption that breaks a word across lines", async () => {
    const metrics = await sceneTextMetrics(
      input("9:16", [
        {
          id: "S1",
          component: "headline_card",
          props: { headline: CUT_HEADLINE },
          lineIds: ["L1"],
          transition: "cut",
        },
        {
          id: "S2",
          component: "kinetic_captions",
          props: { highlight: [] },
          lineIds: ["L2"],
          transition: "cut",
        },
      ]),
    );
    const [headline, captions] = metrics.map(checkSceneText);
    expect(headline!.map((i) => i.kind)).toEqual(["text_overflow"]);
    expect(headline![0]!.detail).toContain('cut off mid-phrase at "Hindi support in —"');
    // The font determines the split point. The operator needs to identify the broken word.
    const split = captions!
      .map((issue) => issue.detail)
      .join(" ")
      .match(/breaks a word across lines \("([A-Z]+) \/ ([A-Z]+)"\)/);
    expect(split?.slice(1).join("")).toBe("CONNECTION");
  });

  it("passes the same line once the planner gives it a component that fits", async () => {
    const metrics = await sceneTextMetrics(
      input("9:16", [
        {
          id: "S1",
          component: "headline_card",
          props: { headline: "Hindi speech models get a PIN code test" },
          lineIds: ["L1"],
          transition: "cut",
        },
        {
          id: "S2",
          component: "headline_card",
          props: { headline: "Try it on a patchy train connection" },
          lineIds: ["L2"],
          transition: "cut",
        },
      ]),
    );
    expect(metrics.flatMap(checkSceneText)).toEqual([]);
  });
});
