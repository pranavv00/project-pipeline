import { describe, expect, it } from "vitest";
import {
  CHECK_OWNER,
  CheckScore,
  REVIEW_CHECKS,
  ReviewScores,
  failedChecks,
  minScore,
  routeReview,
  type ReviewCheck,
} from "../src/review";

function scores(overrides: Partial<Record<ReviewCheck, number>> = {}): ReviewScores {
  return ReviewScores.parse(
    Object.fromEntries(
      REVIEW_CHECKS.map((check) => {
        const score = overrides[check] ?? 5;
        return [check, { score, reason: score < 4 ? `${check} problem` : "" }];
      }),
    ),
  );
}

describe("review scores", () => {
  it("cover the six checks the brief names", () => {
    expect(REVIEW_CHECKS).toEqual([
      "facts",
      "originality",
      "policy",
      "brand_fit",
      "quality",
      "sameness",
    ]);
  });

  it("run from 1 to 5 in whole numbers", () => {
    for (const score of [0, 6, 3.5]) {
      expect(CheckScore.safeParse({ score, reason: "x" }).success, String(score)).toBe(false);
    }
    for (const score of [1, 2, 3, 4, 5]) {
      expect(CheckScore.safeParse({ score, reason: "x" }).success).toBe(true);
    }
  });

  it("need a reason for any score under 4", () => {
    expect(CheckScore.safeParse({ score: 3, reason: "" }).success).toBe(false);
    expect(CheckScore.safeParse({ score: 3, reason: "   " }).success).toBe(false);
    expect(CheckScore.safeParse({ score: 3, reason: "The date is wrong" }).success).toBe(true);
    expect(CheckScore.safeParse({ score: 4, reason: "" }).success).toBe(true);
  });

  it("reject a review that leaves a check out", () => {
    const { sameness: _, ...five } = scores();
    expect(ReviewScores.safeParse(five).success).toBe(false);
  });
});

describe("routeReview", () => {
  it("passes when every check is 4 or above", () => {
    expect(routeReview(scores())).toEqual({ verdict: "pass" });
    expect(routeReview(scores({ facts: 4, quality: 4 }))).toEqual({ verdict: "pass" });
    expect(minScore(scores({ facts: 4 }))).toBe(4);
  });

  it("sends any score under 4 back to the stage that owns the check", () => {
    const expected: Record<ReviewCheck, string> = {
      facts: "writer",
      originality: "writer",
      policy: "packager",
      brand_fit: "editor_in_chief",
      quality: "producer",
      sameness: "scene_planner",
    };
    expect(CHECK_OWNER).toEqual(expected);
    for (const check of REVIEW_CHECKS) {
      expect(routeReview(scores({ [check]: 3 }))).toEqual({
        verdict: "send_back",
        to: expected[check],
        failed: [check],
      });
    }
  });

  it("treats 3 as a fail and 4 as a pass", () => {
    expect(routeReview(scores({ policy: 3 })).verdict).toBe("send_back");
    expect(routeReview(scores({ policy: 4 })).verdict).toBe("pass");
    expect(failedChecks(scores({ policy: 1, sameness: 2 }))).toEqual(["policy", "sameness"]);
  });

  it("sends a video with several failures to the earliest stage among them", () => {
    // The packager, producer and scene planner all run again after the writer.
    expect(routeReview(scores({ policy: 2, quality: 2, facts: 3 }))).toMatchObject({
      to: "writer",
      failed: ["facts", "policy", "quality"],
    });
    expect(routeReview(scores({ policy: 2, sameness: 2 }))).toMatchObject({ to: "scene_planner" });
    expect(routeReview(scores({ brand_fit: 1, facts: 1 }))).toMatchObject({
      to: "editor_in_chief",
    });
  });

  it("sends an originality problem in the visuals to the scene planner", () => {
    expect(routeReview(scores({ originality: 2 }), { originalityIn: "visuals" })).toMatchObject({
      to: "scene_planner",
    });
    expect(routeReview(scores({ originality: 2 }), { originalityIn: "script" })).toMatchObject({
      to: "writer",
    });
  });
});
