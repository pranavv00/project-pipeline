import { describe, expect, it } from "vitest";
import { COMPONENT_IDS, COMPONENT_PROPS, RenderInput } from "@studio/core";
import { DEMO_STYLE_SPECS } from "@studio/db";
import { COMPONENTS } from "../src/remotion/components";
import { pageAt, wordTokens } from "../src/remotion/captions";
import { sceneFrames, videoFrames } from "../src/remotion/scene";
import { sampleFor, sampleVoicedLine, showcaseInput, stylePreview } from "../src/samples";
import { loadTokens } from "../src/tokens";

describe("component registry", () => {
  it("has a component for every ComponentId and nothing else", () => {
    expect(Object.keys(COMPONENTS).sort()).toEqual([...COMPONENT_IDS].sort());
    for (const id of COMPONENT_IDS) {
      expect(typeof COMPONENTS[id].layout).toBe("function");
      expect(typeof COMPONENTS[id].View).toBe("function");
    }
  });
});

describe("samples and previews", () => {
  it("has sample props that pass each component's schema, in English and Hindi", () => {
    for (const language of ["en", "hi"] as const) {
      for (const id of COMPONENT_IDS)
        expect(
          () => COMPONENT_PROPS[id].parse(sampleFor(id, language).props),
          `${language} ${id}`,
        ).not.toThrow();
    }
  });

  it("previews each demo style with its own components, its caption style and the end card last", () => {
    const tokens = loadTokens("demo");
    for (const [slug, spec] of Object.entries(DEMO_STYLE_SPECS)) {
      for (const aspect of spec.aspects) {
        const input = RenderInput.parse(stylePreview(spec, tokens, aspect));
        expect(input.captionStyle, slug).toBe(spec.captionStyle);
        expect(input.aspect).toBe(aspect);
        expect(new Set(input.scenes.map((s) => s.component))).toEqual(new Set(spec.components));
        expect(input.scenes.at(-1)!.component).toBe("end_card");
      }
    }
  });

  it("tiles scenes over the whole video with no gap or overlap in frames", () => {
    const input = showcaseInput(loadTokens("demo"), "16:9");
    let next = 0;
    for (const scene of input.scenes) {
      const f = sceneFrames(scene, input.fps);
      expect(f.from).toBe(next);
      next = f.from + f.durationInFrames;
    }
    expect(next).toBe(videoFrames(input));
  });
});

describe("caption timing", () => {
  const line = sampleVoicedLine(
    "L1",
    "Startups raised ₹1,240 crore this quarter, up 38%",
    1000,
    4000,
  );

  it("keeps an amount and its unit as one highlighted token", () => {
    const amount = line.captions.find((t) => t.text === "₹1,240 crore");
    expect(amount?.highlight).toBe(true);
    expect(line.captions.find((t) => t.text === "this")?.highlight).toBe(false);
  });

  it("shows the page holding the word being spoken, and nothing between lines", () => {
    expect(pageAt([line], 3, 500)).toBeNull();
    const at = pageAt([line], 3, 1000 + 4 * ((4000 - 1000) / line.captions.length) + 10);
    expect(at?.page.map((t) => t.text)).toEqual(["this", "quarter,", "up"]);
    expect(at?.current).toBe(1);
    expect(pageAt([line], 3, 4200)).not.toBeNull();
    expect(pageAt([line], 3, 5000)).toBeNull();
  });

  it("maps laid-out words back to their tokens, even when a token spans two words", () => {
    const mapped = wordTokens(
      ["Raised ₹1,240", "crore today"],
      ["Raised", "₹1,240 crore", "today"],
    );
    expect(mapped.map((l) => l.map((w) => w.token))).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });
});
