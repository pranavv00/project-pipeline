import { createRequire } from "node:module";
import type { ReactElement } from "react";
import { Cutaway, CutMs, type EditPlan } from "@studio/core";
import { expect, it } from "vitest";
import { YellowReel } from "../../src/reel";
import { yellowPlan } from "./yellow-fixture";

// https://react.dev/reference/react-dom/server/renderToStaticMarkup
const { renderToStaticMarkup } = createRequire(import.meta.url)("react-dom/server") as {
  renderToStaticMarkup: (element: ReactElement) => string;
};

function at(frame: number, plan: EditPlan = yellowPlan()) {
  return renderToStaticMarkup(
    <YellowReel
      plan={plan}
      frame={frame}
      width={1080}
      height={1920}
      fps={30}
      aspect="9:16"
      cutSrc=""
    />,
  );
}

it("shows the spoken stat fully settled by the cover frame", () => {
  expect(at(139)).toContain(">AI<");
  expect(at(149)).toContain('data-stat-progress="0.');
  expect(at(149)).not.toContain('data-stat-value="40 lakh"');
  const cover = at(158);
  expect(cover).toContain('data-stat-value="40 lakh"');
  expect(cover).toContain("AI se bachat");
  expect(cover).toContain("#f04ade");
  expect(at(180)).toContain('data-stat-value="40 lakh"');
});

it("cuts from the speaker to olive words, then ordered icon cells on graph paper", () => {
  expect(at(54)).toContain("data-yellow-leak");
  const page = at(60);
  expect(page).toContain("#fdfcc8");
  expect(page).toContain("40px 40px");
  expect(page).toContain(">do<");
  expect(page).not.toContain("data-reel-footage-wrapper");
  expect(at(69)).toContain(">cheezein<");
  const card = at(103);
  expect(card).toContain('data-yellow-card="list"');
  expect(card).toMatch(/data-reel-icon="lightning".*data-reel-icon="coin"/s);
  expect(card).toMatch(/speed → .*cost</);
  expect(card).toContain('data-yellow-caption="under"');
  expect(card).toBe(at(103));
});

it("uses the planned emphasis and language on a question card", () => {
  const plan = yellowPlan();
  plan.cutaways.unshift(
    Cutaway.parse({
      id: "C3",
      beat: "B1",
      graphic: "question",
      startMs: 0,
      endMs: 1300,
      variant: 1,
    }),
  );
  const html = at(34, plan);
  expect(html).toContain("Sawaal");
  expect(html).toContain('color:#f04ade"> jaante');
  expect(html).toContain("hain</span>?");
  expect(html).toContain("rotate(-2deg)");
});

it("lights upcoming words and places a key word below the face", () => {
  const plan = yellowPlan();
  plan.captions.groups[0]!.keyWords = [1];
  expect(at(2, plan)).toContain('data-yellow-caption="side"');
  expect(at(2, plan)).not.toContain("data-yellow-giant");
  expect(at(15, plan)).toMatch(/data-yellow-giant.*top:1350px.*>aap</);
  expect(at(1)).toContain("opacity:0.3");
});

it("swaps the closing words one at a time and holds the last one fully lit", () => {
  expect(at(204)).toContain(">yahi<");
  expect(at(216)).toContain(">sach<");
  const last = at(239);
  expect(last).toMatch(/data-yellow-giant.*opacity:1.*>hai</);
  expect(last).not.toContain("sach");
  expect(last).not.toContain("data-yellow-page");
});

it("holds a planned final card instead of layering a closing punch over it", () => {
  const plan = yellowPlan();
  plan.cutaways.push(
    Cutaway.parse({
      id: "C3",
      beat: "B4",
      graphic: "big_type",
      startMs: 6600,
      endMs: 8000,
      variant: 1,
    }),
  );
  const html = at(239, plan);
  expect(html).toContain('data-yellow-card="big_type"');
  expect(html).toContain('color:#f04ade"> sach');
  expect(html).toContain('data-yellow-caption="under"');
  expect(html).not.toContain("data-yellow-giant");
});

it("keeps both lead and tail clear of the giant on a tight close-up", () => {
  const plan = yellowPlan();
  plan.captions.groups[0]!.keyWords = [1];
  plan.camera = [];
  plan.captions.groups[0]!.words.last = 2;
  plan.captions.groups[0]!.endMs = plan.transcript.words[2]!.cutEndMs;
  plan.captions.groups[1]!.words.first = 3;
  plan.captions.groups[1]!.startMs = plan.transcript.words[3]!.cutStartMs;
  plan.framing[0]!.keys[0]!.face = { left: 0.18, top: 0.2734375, right: 0.86, bottom: 0.7734375 };
  const html = at(23, plan);
  expect(html).toMatch(/data-yellow-caption="low"[^>]*top:1776px/);
  expect(html).toMatch(/data-yellow-caption="side"[^>]*top:432px/);
  expect(html).toMatch(/data-yellow-giant[^>]*top:1513px/);
});

it("settles even a short stat by the first eligible cover frame", () => {
  const plan = yellowPlan();
  plan.cutaways[1]!.endMs = CutMs.parse(5000);
  expect(at(146, plan)).toContain('data-stat-value="40 lakh"');
  expect(at(149, plan)).toContain('data-stat-progress="1.000"');
});

it("keeps the graph paper moving while the completed stat holds", () => {
  const positions = [160, 166, 172, 178, 184].map(
    (frame) => at(frame).match(/background-position:([^;"]+)/)?.[1],
  );
  expect(new Set(positions).size).toBe(positions.length);
});

it("uses both spoken comparison labels and highlights the second", () => {
  const plan = yellowPlan();
  const beat = plan.beats[1]!;
  beat.comparison = { left: beat.items[0]!, right: beat.items[1]! };
  beat.kinds = ["compare"];
  plan.cutaways[0]!.graphic = "compare";
  expect(at(103, plan)).toMatch(/speed .*?>vs<.*?#f04ade">cost</);
});

it("sets the spoken verdict on its own line without inventing an answer", () => {
  const plan = yellowPlan();
  plan.beats[3]!.kinds = ["verdict_yes"];
  plan.cutaways.push(
    Cutaway.parse({
      id: "C3",
      beat: "B4",
      graphic: "stamp",
      startMs: 6600,
      endMs: 8000,
      variant: 0,
    }),
  );
  const html = at(239, plan);
  expect(html).toContain(">Sach<");
  expect(html).toMatch(/>yahi<.*color:#f04ade"><br\/>sach<.* hai</);
});
