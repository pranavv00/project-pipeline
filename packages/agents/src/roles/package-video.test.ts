import { expect, it } from "vitest";
import { PackageDraft, winningTitle } from "@studio/core";
import draft from "../../fixtures/agents/packager/en_Kestrel_pricing-e8cfc0e419.json";

// https://vitest.dev/api/test
it("requires ten scores, a title shorter than 60 and three four-word covers", () => {
  expect(winningTitle(PackageDraft.parse(draft))).toBe(draft.titles[1]!.title);
  expect(PackageDraft.safeParse({ ...draft, titles: draft.titles.slice(1) }).success).toBe(false);
  const bad = structuredClone(draft);
  bad.titles[9]!.title = "x".repeat(60);
  expect(PackageDraft.safeParse(bad).success).toBe(false);
  expect(
    PackageDraft.safeParse({ ...draft, thumbnails: ["one two three four five", "two", "three"] })
      .success,
  ).toBe(false);
});
