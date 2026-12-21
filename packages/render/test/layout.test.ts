import { checkTexts, checkNoOverlap } from "./text-geometry";
import { describe, expect, it } from "vitest";
import {
  COMPONENT_IDS,
  COMPONENT_PROPS,
  RENDER_SIZES,
  type AspectRatio,
  type ComponentId,
  type RenderInput,
} from "@studio/core";
import { inside, makeStage, safeRect, SAFE_AREA } from "../src/layout/safe-area";
import { fitText, measure, wrap, type PlacedText } from "../src/layout/text";
import { captionLayout } from "../src/remotion/caption-layer";
import type { SceneContext } from "../src/remotion/component-types";
import { COMPONENTS } from "../src/remotion/components";
import { sampleInput, sampleVoicedLine } from "../src/samples";
import { LOOK_NAMES, lookTokens, loadTokens } from "../src/tokens";
import { fill, longestProps, variants, type Script } from "./longest";

const ASPECTS: AspectRatio[] = ["9:16", "16:9"];
const BRANDS = [
  { tokens: loadTokens("demo"), script: "latin" as Script, language: "en" as const },
  { tokens: loadTokens("sample-hindi"), script: "devanagari" as Script, language: "hi" as const },
];
/** Every style look, in both scripts: each look has its own type, so each needs its own worst case. */
const LOOKS = LOOK_NAMES.flatMap((look) => [
  {
    look,
    tokens: lookTokens(look, { name: "Tech in 24", handle: "@techin24" }),
    script: "latin" as Script,
    language: "en" as const,
  },
  {
    look,
    tokens: lookTokens(look, { name: "Tech in 24", handle: "@techin24" }),
    script: "devanagari" as Script,
    language: "hi" as const,
  },
]);

describe("safe area", () => {
  it("keeps 9:16 text clear of the Shorts and Reels UI", () => {
    expect(SAFE_AREA["9:16"]).toMatchObject({ top: 0.12, bottom: 0.24, right: 0.14 });
    const r = safeRect("9:16");
    expect(r.y).toBeGreaterThanOrEqual(1920 * 0.12);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y + r.h).toBeLessThanOrEqual(1920 * 0.78);
    expect(r.x + r.w).toBeLessThanOrEqual(1080 * 0.86);
  });

  it("puts the caption band and the scene inside the safe area without overlapping", () => {
    for (const aspect of ASPECTS) {
      for (const position of ["bottom", "middle"] as const) {
        const stage = makeStage(
          aspect,
          { position, maxWordsPerLine: 3, uppercase: false, treatment: "pill", activeWord: "box" },
          { withCaptions: true },
        );
        expect(inside(stage.caption, stage.safe)).toBe(true);
        expect(inside(stage.content, stage.safe)).toBe(true);
        expect(stage.content.y + stage.content.h).toBeLessThanOrEqual(stage.caption.y);
      }
    }
  });
});

describe("text fitting", () => {
  const fonts = loadTokens("demo").fonts;

  it("breaks lines so none is wider than the box", () => {
    const font = { family: "Inter", weight: 400 };
    const lines = wrap(fill(300, "latin"), font, 40, 500);
    for (const line of lines) expect(measure(line, font, 40)).toBeLessThanOrEqual(500);
    expect(lines.join(" ")).toBe(fill(300, "latin"));
  });

  it("breaks a word longer than the line between characters", () => {
    const font = { family: "Inter", weight: 700 };
    const lines = wrap("W".repeat(80), font, 40, 300);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(measure(line, font, 40)).toBeLessThanOrEqual(300);
  });

  it("keeps headline words whole until the minimum readable size", () => {
    const spec = {
      text: "We tried TypeScript 6.1's nightly build with its experimental Content",
      role: "display" as const,
      weight: 800,
      size: 132,
      minSize: 64,
      maxLines: 6,
      lineHeight: 1,
      letterSpacing: -0.025,
      keepWords: true,
    };
    const fitted = fitText(spec, 863, fonts);
    expect(fitted.lines.join(" ")).toBe(spec.text);
    expect(fitted.fontSize).toBe(125);
    expect(fitted.width).toBeLessThanOrEqual(863);
    const atFloor = fitText({ ...spec, minSize: 132 }, 863, fonts);
    expect(atFloor.fontSize).toBe(132);
    expect(atFloor.lines.join(" ")).not.toBe(spec.text);
    expect(atFloor.lines.join("")).toContain("experimental");
  });

  it("shrinks from the preferred size until the line limit holds, and says when it cannot", () => {
    const spec = {
      text: fill(70, "latin"),
      role: "display" as const,
      weight: 800,
      size: 140,
      minSize: 40,
      maxLines: 4,
      lineHeight: 1,
    };
    const fitted = fitText(spec, 800, fonts);
    expect(fitted.overflow).toBe(false);
    expect(fitted.lines.length).toBeLessThanOrEqual(4);
    expect(fitted.fontSize).toBeLessThan(140);
    expect(fitText({ ...spec, maxLines: 1, minSize: 120 }, 300, fonts).overflow).toBe(true);
  });

  it("sets Devanagari in the Devanagari face with no letter spacing", () => {
    const fitted = fitText(
      {
        text: "आज की ख़बर",
        role: "display",
        weight: 800,
        size: 60,
        minSize: 30,
        maxLines: 1,
        lineHeight: 1,
        letterSpacing: 0.2,
      },
      900,
      fonts,
    );
    // The demo display face has no Devanagari, so the browser takes every Devanagari glyph from the brand's face.
    expect(fitted.font.fallback).toBe(fonts.devanagari);
    expect(fitted.letterSpacing).toBe(0);
  });
});

function contextFor(input: RenderInput, component: ComponentId): SceneContext {
  return {
    tokens: input.tokens,
    stage: makeStage(input.aspect, input.tokens.captions, {
      withCaptions: component !== "kinetic_captions",
    }),
    fps: 30,
    durationInFrames: 180,
    language: input.language,
    lines: input.lines,
    opening: false,
    endsOnCut: true,
  };
}

function worstCases(
  tokens: SceneContext["tokens"],
  script: Script,
  language: "en" | "hi",
  name: string,
  frames: number[],
) {
  for (const aspect of ASPECTS) {
    const longest = longestProps(script);
    const cases = [
      ...COMPONENT_IDS.map((component) => ({ component, props: longest[component] })),
      ...variants(script).map((v) => ({ component: v.component, props: v.props })),
    ];
    cases.forEach(({ component, props }, n) => {
      it(`${name} ${aspect} ${component} #${n}`, () => {
        // Kinetic captions draws the narration, so give it long words to set.
        const narration = Array.from({ length: 14 }, (_, i) => fill(14, script, i)).join(" ");
        const input = sampleInput({
          components: [component],
          aspect,
          tokens,
          language,
          captionStyle: "word_by_word",
          sceneMs: 6000,
        });
        const ctx = contextFor(
          { ...input, lines: [sampleVoicedLine("L1", narration, 0, 6000)] },
          component,
        );
        const stage = ctx.stage;
        expect(stage.width).toBe(RENDER_SIZES[aspect].width);
        const def = COMPONENTS[component] as unknown as {
          layout: (p: unknown, c: SceneContext, f: number) => { texts: Record<string, PlacedText> };
        };
        const parsed = COMPONENT_PROPS[component].parse(props);
        for (const frame of frames) {
          const { texts } = def.layout(parsed, ctx, frame);
          checkTexts(texts, stage, `${component} frame ${frame}`);
          checkNoOverlap(texts, `${component} frame ${frame}`);
          if (component !== "kinetic_captions") {
            for (const [k, t] of Object.entries(texts))
              expect(
                inside(t.rect, stage.content),
                `${component} ${k} runs into the caption band`,
              ).toBe(true);
          }
        }
      });
    });
  }
}

describe("every component at its longest allowed text", () => {
  for (const brand of BRANDS)
    worstCases(brand.tokens, brand.script, brand.language, brand.tokens.name, [0, 45, 90, 150]);
});

describe("every component at its longest allowed text, in every style look", () => {
  for (const l of LOOKS)
    worstCases(l.tokens, l.script, l.language, `${l.look} ${l.language}`, [0, 120]);
});

describe("overlap check", () => {
  it("catches two blocks that cover each other", () => {
    const fonts = loadTokens("demo").fonts;
    const fitted = fitText(
      {
        text: "Overlap",
        role: "body",
        weight: 700,
        size: 40,
        minSize: 40,
        maxLines: 1,
        lineHeight: 1.2,
      },
      400,
      fonts,
    );
    const a = { ...fitted, rect: { x: 100, y: 100, w: 400, h: fitted.height } };
    const b = { ...fitted, rect: { x: 120, y: 110, w: 400, h: fitted.height } };
    expect(() => checkNoOverlap({ a, b }, "test")).toThrow(/overlaps/);
    const c = { ...fitted, rect: { x: 100, y: 100 + fitted.height + 2, w: 400, h: fitted.height } };
    expect(() => checkNoOverlap({ a, c }, "test")).not.toThrow();
  });
});

describe("caption layer", () => {
  for (const brand of [
    ...BRANDS,
    ...LOOKS.map((l) => ({ ...l, tokens: { ...l.tokens, name: `${l.look} ${l.language}` } })),
  ]) {
    for (const aspect of ASPECTS) {
      for (const captionStyle of ["word_by_word", "phrase_block"] as const) {
        it(`${brand.tokens.name} ${aspect} ${captionStyle} stays in its band at the longest words`, () => {
          const text = Array.from({ length: 24 }, (_, i) => fill(16, brand.script, i)).join(" ");
          const base = sampleInput({
            components: ["headline_card"],
            aspect,
            tokens: brand.tokens,
            language: brand.language,
            captionStyle,
            sceneMs: 8000,
          });
          const input = { ...base, lines: [sampleVoicedLine("L1", text, 0, 8000)] };
          for (let ms = 0; ms < 8000; ms += 250) {
            const layout = captionLayout(input, ms);
            expect(layout).not.toBeNull();
            const stage = makeStage(aspect, brand.tokens.captions, { withCaptions: true });
            checkTexts({ caption: layout!.block }, stage, `caption at ${ms}ms`);
            expect(inside(layout!.block.rect, stage.caption)).toBe(true);
          }
        });
      }
    }
  }

  it("does not caption a kinetic_captions scene, which is its own caption", () => {
    const input = sampleInput({
      components: ["kinetic_captions", "headline_card"],
      aspect: "9:16",
      tokens: loadTokens("demo"),
      language: "en",
      captionStyle: "word_by_word",
    });
    expect(captionLayout(input, 1000)).toBeNull();
    expect(captionLayout(input, 4000)).not.toBeNull();
  });

  it("sets highlighted tokens apart and shows a few words at a time", () => {
    const input = sampleInput({
      components: ["stat_callout"],
      aspect: "9:16",
      tokens: loadTokens("demo"),
      language: "en",
      captionStyle: "word_by_word",
    });
    const shown = new Set<string>();
    for (let ms = 0; ms < 3000; ms += 50) {
      const layout = captionLayout(input, ms);
      if (!layout) continue;
      expect(layout.page.length).toBeLessThanOrEqual(input.tokens.captions.maxWordsPerLine);
      for (const t of layout.page) if (t.highlight) shown.add(t.text);
    }
    expect([...shown]).toContain("₹1,240 crore");
  });
});
