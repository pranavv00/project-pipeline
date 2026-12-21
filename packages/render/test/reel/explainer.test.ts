import { createRequire } from "node:module";
import { createElement, type ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { ExplainerReel } from "../../src/reel";
import { explainerPlan } from "./explainer-plan";

// https://react.dev/reference/react-dom/server/renderToStaticMarkup
const { renderToStaticMarkup } = createRequire(import.meta.url)("react-dom/server") as {
  renderToStaticMarkup: (element: ReactElement) => string;
};

function frame(index: number, plan = explainerPlan()) {
  return renderToStaticMarkup(
    createElement(ExplainerReel, {
      plan,
      aspect: "9:16",
      frame: index,
      fps: 30,
      width: 1080,
      height: 1920,
      cutSrc: "",
    }),
  );
}

describe("explainer split", () => {
  it("opens on the question and dims upcoming words until the lime wipe", () => {
    const first = frame(0);
    expect(first).toContain("Ek sawaal");
    expect(first).toContain("hain?");
    expect(first).toContain('data-reel-icon="brain"');
    expect(first).toContain('data-reel-word="2" data-reel-word-lit="0.00"');
    expect(first).toContain("opacity:0.26");
    const said = frame(32);
    expect(said).toContain('data-reel-word="2" data-reel-word-lit="1.00"');
    expect(said).toContain("background-size:100% 80%");
    expect(said).toContain("socho…");
    expect(said).toBe(frame(32));
  });
  it("keeps a negation in a long planned opening title", () => {
    const plan = explainerPlan();
    const beat = plan.beats[0]!;
    beat.kinds = ["statement"];
    beat.concepts = [{ name: "ai", icon: "chip", word: 0 }];
    ["AI", "doesn't", "necessarily", "require"].forEach((roman, i) => {
      plan.transcript.words[i]!.roman = roman;
    });
    const headline = frame(0, plan).split("data-reel-caption-group")[0]!;
    expect(headline).toContain("doesn&#x27;t");
    expect(headline).toContain("necessarily");
    expect(headline).toContain("require");
  });
  it("draws numbered list items, a connecting arrow and both planned icons", () => {
    const list = frame(114);
    expect(list).toContain('data-reel-icon="lightning"');
    expect(list).toContain('data-reel-icon="coin"');
    expect(list).toContain(">1</div>");
    expect(list).toContain(">2</div>");
    expect(list).toContain("clip-path:inset(0 0% 0 0)");
    expect(list).toContain(">speed</div>");
    expect(list).toContain(">cost</div>");
  });
  it("lands on the spoken stat and holds it through cover selection", () => {
    expect(frame(133)).not.toContain('data-stat-value="40 lakh"');
    for (const i of [149, 158, 165]) {
      const stat = frame(i);
      expect(stat).toContain('data-stat-value="40 lakh"');
      expect(stat).toContain(">40</div>");
      expect(stat).toContain(">lakh</div>");
      expect(stat).toContain('data-reel-icon="chip"');
    }
  });
  it("uses the exact percentage for a bar even without a scheduled counter", () => {
    const plan = explainerPlan();
    plan.cutaways = [];
    Object.assign(plan.beats[2]!.numbers[0]!, { display: "40%", unit: "%" });
    expect(frame(133, plan)).toContain('data-stat-value="40%"');
    expect(frame(133, plan)).toContain("scaleX(0.4)");
  });
  it("settles a late spoken number before the shared 850 ms cover time", () => {
    const plan = explainerPlan();
    plan.beats[2]!.numbers[0]!.words = { first: 13, last: 13 };
    expect(frame(140, plan)).not.toContain('data-stat-value="40 lakh"');
    expect(frame(158, plan)).toContain('data-stat-value="40 lakh"');
  });
  it("shows a second spoken figure without running a counter outside its cutaway", () => {
    const plan = explainerPlan();
    plan.cutaways[1]!.endMs = plan.transcript.words[12]!.cutEndMs;
    plan.beats[2]!.numbers.push({
      display: "67%",
      value: 67,
      unit: "%",
      words: { first: 13, last: 13 },
    });
    plan.transcript.words[13]!.roman = "67%";
    expect(frame(172, plan)).toContain('data-stat-value="40 lakh"');
    const later = frame(178, plan);
    expect(later).toContain('data-stat-value="67%"');
    expect(later).toContain("scaleX(0.67)");
  });
  it("fits long text-only list labels across several lines at readable size", () => {
    const plan = explainerPlan();
    const beat = plan.beats[1]!;
    beat.concepts = [];
    beat.items[0]!.label = "but now you have enough";
    expect(frame(114, plan)).toMatch(
      /font-size:(?:2[89]|[3-6]\d)px;[^>]*>but now you have enough</,
    );
  });
  it("draws the planned pair and replaces the arrow with the comparison chip", () => {
    const plan = explainerPlan();
    const beat = plan.beats[1]!;
    beat.comparison = { left: beat.items[0]!, right: beat.items[1]! };
    plan.cutaways[0]!.graphic = "compare";
    const pair = frame(114, plan);
    expect(pair).toContain(">vs</div>");
    expect(pair).toContain(">speed</span>");
    expect(pair).toContain(">cost</span>");
    expect(pair).not.toContain("clip-path:inset");
  });
  it("resolves verdicts with a lime tick or red cross and the emphasis word", () => {
    const plan = explainerPlan();
    const last = plan.beats[3]!;
    last.kinds = ["verdict_yes"];
    expect(frame(239, plan)).toContain('data-reel-icon="check"');
    last.kinds = ["verdict_no"];
    const no = frame(239, plan);
    expect(no).toContain('data-reel-icon="cross"');
    expect(no).toContain("rotate(-9deg)");
    expect(no).toContain(">SACH</div>");
  });
  it("keeps the last headline and fully lit caption through frame 239", () => {
    const last = frame(239);
    expect(last).toContain('data-reel-beat="B4"');
    expect(last).toContain("background-size:100% 78%");
    expect(last).toContain('data-reel-caption-held="true"');
    expect(last.match(/data-reel-word-lit="1.00"/g)).toHaveLength(3);
    expect(last).toContain(">sach</span>");
    expect(last).not.toContain("data-stat-value");
  });
  it("finishes the last list's arrow even when a spoken cue lands near the end", () => {
    const plan = explainerPlan();
    const beat = plan.beats[3]!;
    beat.kinds = ["list"];
    beat.items = [
      { words: { first: 15, last: 15 }, label: "sach" },
      { words: { first: 16, last: 16 }, label: "hai" },
    ];
    plan.transcript.words.slice(14).forEach((word, i) => {
      const cutStartMs = 7750 + i * 50;
      Object.assign(word, {
        cutStartMs,
        cutEndMs: cutStartMs + 30,
        sourceStartMs: cutStartMs + 1500,
        sourceEndMs: cutStartMs + 1530,
      });
    });
    Object.assign(plan.captions.groups[3]!, { startMs: 7710, endMs: 7880 });
    expect(frame(238, plan)).toContain("clip-path:inset(0 100% 0 0)");
    expect(frame(239, plan)).toContain("clip-path:inset(0 0% 0 0)");
  });
});
