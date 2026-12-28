import { createRequire } from "node:module";
import { createElement, type ReactElement } from "react";
import { CutMs } from "@studio/core";
import { it, expect } from "vitest";
import { DataReel } from "../../src/reel";
import { dataPlan } from "./data-fixture";

// https://react.dev/reference/react-dom/server/renderToStaticMarkup
const { renderToStaticMarkup } = createRequire(import.meta.url)("react-dom/server") as {
  renderToStaticMarkup: (element: ReactElement) => string;
};

function draw(frame: number, plan = dataPlan()) {
  return renderToStaticMarkup(
    createElement(DataReel, {
      plan,
      frame,
      fps: 30,
      aspect: "9:16",
      cutSrc: "",
      width: 1080,
      height: 1920,
    }),
  );
}

it("opens with a question, a framed speaker and dim upcoming words", () => {
  const html = draw(0);
  expect(html).toContain(">Sawaal<");
  expect(html).toContain(">?</div>");
  expect(html).toContain("jaante");
  expect(html).toContain("width:640px;height:610px");
  expect(html).toContain('data-reel-word-lit="0.00"');
  expect(html).not.toContain("height:48px");
});

it("shows a question whole, and marks where a very long one is cut", () => {
  const plan = dataPlan();
  const { first, last } = plan.beats[0]!.words;
  const said = (text: string) => {
    const words = text.split(" ");
    const shown = plan.transcript.words.map((w, i) => ({
      ...w,
      roman: i >= first && i <= last ? (words[i - first] ?? w.roman) : w.roman,
    }));
    const html = draw(20, { ...plan, transcript: { ...plan.transcript, words: shown } });
    return html
      .slice(html.indexOf(">?</div>"), html.indexOf("width:640px"))
      .replace(/<[^>]*>/g, "");
  };
  const count = last - first + 1;
  const short = Array.from({ length: count }, (_, i) => "word" + i).join(" ");
  for (const word of short.split(" ")) expect(said(short)).toContain(word);
  const long = Array.from({ length: count }, (_, i) => "extraordinarily" + i).join(" ");
  expect(said(long)).toContain("…");
});

it("pairs list labels with their shared icons", () => {
  const html = draw(111);
  expect(html).toContain('data-cutaway="list"');
  expect(html).toContain("SPEED · COST");
  expect(html).toContain('data-reel-icon="lightning"');
  expect(html).toContain('data-reel-icon="coin"');
  expect(draw(111)).toEqual(html);
});

it("counts displayed digits, preserves the unit, and resolves by cover time even on a late onset", () => {
  const plan = dataPlan();
  const n = plan.beats[2]!.numbers[0]!;
  n.value = 4000000;
  expect(draw(132, plan)).toContain(">24<span");
  expect(draw(165, plan)).toContain(">40<span");
  expect(draw(165, plan)).toContain(" lakh</span>");
  n.words = { first: 13, last: 13 };
  plan.cutaways = [];
  expect(draw(165, plan)).toContain(">40<span");
});

it("fills ten-cell percentages, fractional bars and multiplier bars to scale", () => {
  const plan = dataPlan();
  const n = plan.beats[2]!.numbers[0]!;
  Object.assign(n, { display: "40%", unit: "%", value: 40 });
  const html = draw(169, plan);
  expect(html.match(/width:62px;height:62px/g)).toHaveLength(10);
  expect(html.match(/background:#b8ff46;opacity:1"/g)).toHaveLength(4);
  Object.assign(n, { display: "37.5%", value: 37.5 });
  expect(draw(169, plan)).toContain("width:285px;height:48px");
  Object.assign(n, { display: "4x", unit: "times", value: 4 });
  expect(draw(169, plan)).toContain("width:140px;height:42px");
  expect(draw(169, plan)).toContain("width:560px;height:42px");
});

it("counts a spelled-out value and lands on the exact planned display", () => {
  const plan = dataPlan();
  Object.assign(plan.beats[2]!.numbers[0]!, { display: "forty people", value: 40, unit: "people" });
  expect(draw(132, plan)).toContain('data-stat-value="24"');
  expect(draw(165, plan)).toContain('data-stat-value="forty people"');
});

it("parks the previous figure and holds the closing words fully lit", () => {
  const html = draw(239);
  expect(html).toContain('data-reel-beat="B4"');
  expect(html).toContain("40 lakh");
  expect(html).toContain("sach");
  expect(html).toContain('data-reel-caption-held="true"');
  expect(html).toContain('data-reel-word="16" data-reel-word-lit="1.00"');
});

it("compares against the last different figure only for a matching unit", () => {
  const plan = dataPlan();
  const opening = plan.beats[0]!;
  opening.kinds = ["number"];
  opening.numbers = [{ words: opening.words, display: "10 lakh", value: 10, unit: "lakh" }];
  expect(draw(169, plan)).toContain("width:140px;height:42px");
  opening.numbers[0]!.unit = "years";
  expect(draw(169, plan)).not.toContain("height:42px");
});

it("uses only the plan's comparison labels and negative emphasis", () => {
  const plan = dataPlan();
  const list = plan.beats[1]!;
  list.kinds = ["compare"];
  list.comparison = { left: list.items[0]!, right: list.items[1]! };
  plan.cutaways = [];
  const html = draw(114, plan);
  expect(html).toContain(">speed</div>");
  expect(html).toContain(">cost</div>");
  expect(html).toContain(">vs<");
  plan.beats[3]!.kinds = ["verdict_no"];
  plan.transcript.words[15]!.roman = "nahi";
  const closing = draw(239, plan);
  expect(closing).toContain("#ff4a36");
  expect(closing).toContain(">nahi</div>");
});

it("keeps the mouth in the card when the speaker leans close", () => {
  const plan = dataPlan();
  plan.framing[0]!.keys[0]!.face = { left: 0.18, right: 0.86, top: 0.27, bottom: 0.77 };
  const html = draw(0, plan);
  expect(html).toContain("top:-334px");
  expect(html).toContain("width:630px;height:1120px");
});

it("shows a later percentage in the same beat and keeps both final values on screen", () => {
  const plan = dataPlan();
  const beat = plan.beats[2]!;
  beat.numbers.push({ words: { first: 13, last: 13 }, display: "67%", value: 67, unit: "%" });
  plan.transcript.words[13]!.roman = "67%";
  expect(draw(151, plan)).toContain('data-stat-value="40 lakh"');
  const cover = draw(165, plan);
  expect(cover).toContain('data-stat-value="67%"');
  expect(cover).toContain('data-stat-progress="1.000"');
  expect(cover).toContain(">40 lakh<");
  expect(draw(239, plan)).toContain(">67%<");
});

it("shows the shared flow card only inside its planned interval", () => {
  const plan = dataPlan();
  plan.beats[1]!.kinds = ["process"];
  plan.cutaways[0]!.graphic = "flow";
  expect(draw(111, plan)).toContain("polygon(");
  expect(draw(119, plan)).not.toContain("polygon(");
});

it("lands before the adjusted reviewer frame when a stat card starts late", () => {
  const plan = dataPlan();
  plan.cutaways[1]!.startMs = CutMs.parse(5400);
  plan.cutaways[1]!.endMs = CutMs.parse(6550);
  plan.beats[2]!.numbers[0]!.words = { first: 13, last: 13 };
  expect(draw(188, plan)).toContain('data-stat-progress="1.000"');
});

it("wraps multi-word list labels inside their cells at phone size", () => {
  const plan = dataPlan();
  const list = plan.beats[1]!;
  list.concepts = list.concepts.filter((c) => c.icon !== "lightning");
  list.items[0]!.label = "but now you have enough";
  const html = draw(111, plan);
  expect(html).toContain("width:240px;height:188px");
  expect(html).toContain("font-size:30px");
  expect(html).toContain(">but now you have enough</span>");
  expect(html).toContain('data-reel-icon="coin"');
});
