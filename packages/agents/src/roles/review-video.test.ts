import { expect, it, expectTypeOf } from "vitest";
import { ReviewerInput } from "./review-video";
import { ReviewAnswer } from "@studio/core";
import recording from "../../fixtures/agents/reviewer/How_Kestrel_changed_its_hosted_pricing-a98a6c8978-29a9409c.json";

it("permits only viewer material, including inside nested input objects", () => {
  type KeysOfUnion<T> = T extends unknown ? keyof T : never;
  expectTypeOf<KeysOfUnion<ReviewerInput>>().toEqualTypeOf<
    "origin" | "video" | "package" | "sources" | "transcript"
  >();
  const input: ReviewerInput = {
    video: { onScreen: [], frames: ["frame.png"], captions: ["Kestrel pricing"] },
    package: {
      title: "Kestrel pricing",
      caption: "Rates",
      description: "Pricing",
      tags: ["tech"],
      hashtags: ["#tech"],
      thumbnails: ["a", "b", "c"].map((text) => ({ text, path: text + ".png" })),
    },
    sources: [
      { url: "https://kestrel.example/release", title: "Rates", publisher: "Labs", page: "50%" },
    ],
  };
  expect(ReviewerInput.parse(input)).toEqual(input);
  for (const field of ["brief", "script", "plan", "notes", "scenePlan"]) {
    expect(ReviewerInput.safeParse({ ...input, [field]: {} }).success).toBe(false);
    expect(
      ReviewerInput.safeParse({ ...input, video: { ...input.video, [field]: {} } }).success,
    ).toBe(false);
  }
});
it("refuses unjustified low scores and out-of-range choices", () => {
  expect(ReviewAnswer.safeParse({ ...recording, thumbnail: 4 }).success).toBe(false);
  expect(
    ReviewAnswer.safeParse({
      ...recording,
      scores: { ...recording.scores, facts: { score: 3, reason: " " } },
    }).success,
  ).toBe(false);
});
