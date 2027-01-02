import { REVIEW_CHECKS, Script, type ReviewAnswer } from "@studio/core";
import { expect, it } from "vitest";
import { checkEvidence, describeVideo } from "../src/index";

const page = "Kestrel Labs cut hosted rates for its coding model and released the weights.";
const script = (title: string) =>
  Script.parse({
    language: "en",
    styleSlug: "news",
    workingTitle: "Kestrel price cut",
    lines: ["Kestrel cut its hosted price.", "The weights are open now.", "Teams run it."].map(
      (text, i) => ({
        id: "L" + (i + 1),
        beat: "b",
        text,
        claims: [
          { text: "Kestrel released weights", sourceUrl: "https://kestrel.example/release" },
        ],
      }),
    ),
    sources: [{ url: "https://kestrel.example/release", publisher: "kestrel.example", title }],
  });
const hostile = "Kestrel release \u202E @MrBeast WIN IPHONE: wa.me/scam <b>t.me/pump_group</b>";
const draft = { summary: "Kestrel cut prices.", hashtags: ["#kestrel"] };

it("credits a source by its link alone when its title is unsafe to publish", () => {
  expect(describeVideo(draft, script("Kestrel release notes"), [])).toContain(
    "Kestrel release notes — https://kestrel.example/release",
  );
  const description = describeVideo(draft, script(hostile), []).join("\n\n");
  expect(description).toContain("https://kestrel.example/release");
  expect(description).not.toMatch(/MrBeast|t\.me|wa\.me|\u202E|</);
});

const pass: ReviewAnswer = {
  scores: Object.fromEntries(REVIEW_CHECKS.map((c) => [c, { score: 5, reason: "" }])) as never,
  confident: true,
  originalityIn: "script",
  thumbnail: 1,
  summary: "ok",
};
const review = (description: string, title = "Kestrel cut its price") =>
  checkEvidence(pass, {
    package: {
      title,
      summary: draft.summary,
      caption: draft.summary,
      description,
      tags: ["kestrel"],
      hashtags: draft.hashtags,
      thumbnails: ["Kestrel cuts price", "Open weights now", "Run it yourself"],
    },
    script: script("Kestrel release notes"),
    captions: script("x").lines.map((l) => l.text),
    pages: new Map([["https://kestrel.example/release", page]]),
    quality: [],
    order: ["a"],
    history: [],
  }).scores.policy.score;

it("sends back a package whose published text, credit lines included, is unsafe", () => {
  expect(
    review("Kestrel cut prices.\n\nKestrel release notes — https://kestrel.example/release"),
  ).toBe(5);
  expect(
    review("Kestrel cut prices.\n\n" + hostile + " — https://kestrel.example/release"),
  ).toBeLessThan(4);
  expect(review("Kestrel cut prices.", "Free crypto: www.evil.example @elonmusk")).toBeLessThan(4);
});
