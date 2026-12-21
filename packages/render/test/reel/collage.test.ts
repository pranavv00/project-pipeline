import { createRequire } from "node:module";
import { createElement, type ReactElement } from "react";
import { CutMs } from "@studio/core";
import { describe, it, expect } from "vitest";
import { CollageReel, IMPLEMENTED_REEL_LOOKS, measureReelText } from "../../src/reel";
import { collagePlan } from "./collage-fixture";

// https://react.dev/reference/react-dom/server/renderToStaticMarkup
const { renderToStaticMarkup } = createRequire(import.meta.url)("react-dom/server") as {
  renderToStaticMarkup: (element: ReactElement) => string;
};

function at(frame: number, plan = collagePlan()) {
  return renderToStaticMarkup(
    createElement(CollageReel, {
      plan,
      frame,
      fps: 30,
      width: 1080,
      height: 1920,
      aspect: "9:16",
      cutSrc: "",
    }),
  );
}

describe("paper collage", () => {
  it("writes the question on ruled graph paper above the photo", () => {
    expect(IMPLEMENTED_REEL_LOOKS).toContain("collage");
    const page = at(48);
    expect(page).toContain('data-paper="graph"');
    expect(page).toContain("Kya aap jaante");
    expect(page).toContain("hain?");
    expect(page).toContain("clip-path:inset(0 0% 0 0)");
    expect(page).toContain("data-reel-footage-wrapper");
    expect(at(24)).not.toContain("clip-path:inset(0 0% 0 0)");
  });
  it("uses the shared torn list cards with the planned items", () => {
    const page = at(116);
    expect(page).toContain('data-cutaway="list"');
    expect(page).toContain(">speed<");
    expect(page).toContain(">cost<");
    expect(page).toContain('data-reel-icon="coin"');
    expect(page).not.toContain("hain?");
  });
  it.each(["list", "compare", "flow"] as const)(
    "keeps every line of a long label inside its torn %s card",
    (graphic) => {
      for (const label of ["but now you have enough", "responsibilities", "internationalisation"]) {
        const plan = collagePlan();
        const beat = plan.beats[1]!;
        beat.items[0]!.label = label;
        beat.items[1]!.label = label;
        plan.cutaways[0]!.graphic = graphic;
        if (graphic === "compare")
          beat.comparison = { left: beat.items[0]!, right: beat.items[1]! };
        const page = at(116, plan);
        const [font, weight, room] =
          graphic === "flow" ? (["sans", 700, 648] as const) : (["hand", 800, 320 - 40] as const);
        const blocks = [
          ...page.matchAll(
            /font-size:(\d+)px;[^"]*white-space:pre[^"]*"[^>]*>((?:<div>[^<]+<\/div>)+)/g,
          ),
        ];
        expect(blocks).toHaveLength(2);
        for (const [, size, html] of blocks) {
          const lines = [...html!.matchAll(/<div>([^<]+)<\/div>/g)].map((m) => m[1]!);
          expect(lines.join("").replaceAll(" ", "")).toBe(label.replaceAll(" ", ""));
          expect(lines.length).toBeLessThanOrEqual(3);
          expect(Number(size)).toBeGreaterThanOrEqual(24);
          for (const line of lines)
            expect(measureReelText(line, font, weight, Number(size))).toBeLessThanOrEqual(room);
        }
      }
    },
  );

  it("respects a second cutaway on the same beat", () => {
    const plan = collagePlan();
    plan.cutaways[0]!.endMs = CutMs.parse(3000);
    plan.cutaways.splice(1, 0, {
      id: "C3",
      beat: "B2",
      graphic: "flow",
      startMs: CutMs.parse(3100),
      endMs: CutMs.parse(3900),
      variant: 1,
    });
    expect(at(80, plan)).toContain('data-cutaway="list"');
    expect(at(91, plan)).not.toContain('data-cutaway="list"');
    expect(at(116, plan)).toContain('data-cutaway="flow"');
  });

  it("keeps a planned card visible across a sentence boundary until its end", () => {
    const plan = collagePlan();
    plan.cutaways[0]!.endMs = CutMs.parse(4900);
    plan.cutaways[1]!.startMs = CutMs.parse(4900);
    expect(at(140, plan)).toContain('data-cutaway="list"');
    expect(at(140, plan)).not.toContain('data-cutaway="stat"');
    expect(at(148, plan)).not.toContain('data-cutaway="list"');
    expect(at(148, plan)).toContain('data-cutaway="stat"');
  });

  it("lands the exact figure on every cover while four bars grow", () => {
    const early = at(151),
      late = at(180);
    for (const page of [early, late]) {
      expect(page).toContain('data-cutaway="stat"');
      expect(page).toContain(">40<");
      expect(page).toContain(">lakh<");
    }
    expect(early).not.toContain("scaleY(1)");
    expect(late.match(/scaleY\(1\)/g)).toHaveLength(4);
  });
  it("holds the final card and fully lit strip through the last frame", () => {
    const page = at(239);
    expect(page).toContain('data-reel-beat="B4"');
    expect(page).toContain(">Sach<");
    expect(page).toContain('data-reel-caption-held="true"');
    expect(page).toContain('data-reel-word="16" data-reel-word-lit="1.00"');
    expect(page).toEqual(at(239));
  });
  it("paginates long speech without carrying a number back to an earlier sheet", () => {
    const plan = collagePlan();
    plan.cutaways = [];
    plan.beats = [{ ...plan.beats[2]!, words: { first: 0, last: 16 } }];
    expect(at(50, plan)).not.toContain(">40<");
    expect(at(154, plan)).toContain(">40<");
    expect(at(239, plan)).not.toContain(">40<");
    expect(plan.beats[0]!.words).toEqual({ first: 0, last: 16 });
  });

  it("keeps the last word lit and moves the strip below a close face", () => {
    const plan = collagePlan();
    plan.framing[0]!.keys.at(-1)!.face = { left: 0.1, top: 0.2, right: 0.9, bottom: 0.95 };
    plan.captions.groups.at(-1)!.keyWords = [16];
    const page = at(239, plan);
    expect(page).toContain("top:1750px");
    expect(page).toMatch(/data-reel-word="16"[^>]*opacity:1;color:#1f3a6e;font-style:italic/);
  });

  it("keeps the paper moving every 400 ms even with a locked camera", () => {
    const plan = collagePlan();
    plan.camera = [];
    let previous = 0;
    for (let frame = 0; frame < 240; frame += 12) {
      const zoom = at(frame, plan).match(/transform-origin:50% 30%;transform:scale\(([\d.]+)\)/);
      expect(Number(zoom?.[1])).toBeGreaterThan(previous);
      previous = Number(zoom?.[1]);
    }
  });

  it("draws the connection between two named concept stickers", () => {
    const plan = collagePlan();
    plan.beats[3]!.concepts = [
      { name: "ai", icon: "chip", word: 14 },
      { name: "money", icon: "coin", word: 16 },
    ];
    const page = at(239, plan);
    expect(page).toContain('data-reel-icon="chip"');
    expect(page).toContain('data-reel-icon="coin"');
    expect(page).toContain("clip-path:inset(-20% -10% -20% 0)");
    expect(at(201, plan)).toContain("clip-path:inset(-20% 100% -20% 0)");
  });

  it("stamps only the planned verdict", () => {
    const plan = collagePlan();
    plan.beats[3]!.kinds = ["verdict_no"];
    expect(at(239, plan)).toContain('data-reel-icon="cross"');
    plan.beats[3]!.kinds = ["verdict_yes"];
    expect(at(239, plan)).toContain('data-reel-icon="check"');
  });

  it("uses only planned concepts and advances the clock and route", () => {
    const plan = collagePlan();
    const beat = plan.beats[3]!;
    beat.concepts = [{ name: "time", icon: "clock", word: 14 }];
    expect(at(230, plan)).toContain('data-paper="sepia"');
    expect(at(230, plan)).toContain("50 50)");
    beat.concepts = [{ name: "world", icon: "globe", word: 14 }];
    expect(at(230, plan)).toContain("#a8d3d6");
    expect(at(230)).not.toContain("#a8d3d6");
    beat.concepts[0]!.word = 16;
    expect(at(239, plan)).toContain('transform="translate(248 4)"');
    expect(at(239, plan)).toContain("scaleX(1)");
  });
});
