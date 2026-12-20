import { z } from "zod";
import { REWORK_TARGETS, type ReworkStage } from "./video-state";

/**
 * The reviewer's contract. The reviewer sees only the finished video, the
 * package and the source list, and scores six checks from 1 to 5.
 */
export const REVIEW_CHECKS = [
  "facts",
  "originality",
  "policy",
  "brand_fit",
  "quality",
  "sameness",
] as const;
export const ReviewCheck = z.enum(REVIEW_CHECKS);
export type ReviewCheck = z.infer<typeof ReviewCheck>;

/** A check passes at this score or above. Anything lower sends the video back. */
export const PASS_SCORE = 4;

export const CheckScore = z
  .object({
    score: z.int().min(1).max(5),
    reason: z.string().trim(),
  })
  .refine((check) => check.score >= PASS_SCORE || check.reason.length > 0, {
    message: `a score under ${PASS_SCORE} needs a reason`,
    path: ["reason"],
  });
export type CheckScore = z.infer<typeof CheckScore>;

export const ReviewScores = z.object({
  facts: CheckScore,
  originality: CheckScore,
  policy: CheckScore,
  brand_fit: CheckScore,
  quality: CheckScore,
  sameness: CheckScore,
});
export type ReviewScores = z.infer<typeof ReviewScores>;

/** The stage that owns each check, and so the stage a low score sends the video back to. */
export const CHECK_OWNER: Record<ReviewCheck, ReworkStage> = {
  facts: "writer",
  originality: "writer",
  policy: "packager",
  brand_fit: "editor_in_chief",
  quality: "producer",
  sameness: "scene_planner",
};

/** Stages in pipeline order. Sending back to an earlier stage reruns every later one. */
const STAGE_ORDER = Object.keys(REWORK_TARGETS) as ReworkStage[];

export function minScore(scores: ReviewScores): number {
  return Math.min(...REVIEW_CHECKS.map((check) => scores[check].score));
}

export function failedChecks(scores: ReviewScores): ReviewCheck[] {
  return REVIEW_CHECKS.filter((check) => scores[check].score < PASS_SCORE);
}

export type ReviewRoute =
  { verdict: "pass" } | { verdict: "send_back"; to: ReworkStage; failed: ReviewCheck[] };

/**
 * What a set of scores means. Every check at 4 or above is a pass. Otherwise
 * the video goes back to the earliest stage that owns a failed check, since
 * the stages after it run again anyway.
 *
 * An originality problem in the visuals, not the words, belongs to the scene
 * planner; the reviewer says which through `originalityIn`.
 */
export function routeReview(
  scores: ReviewScores,
  options: { originalityIn?: "script" | "visuals" } = {},
): ReviewRoute {
  const failed = failedChecks(scores);
  if (failed.length === 0) return { verdict: "pass" };
  const owners = failed.map((check) =>
    check === "originality" && options.originalityIn === "visuals"
      ? "scene_planner"
      : CHECK_OWNER[check],
  );
  const to = STAGE_ORDER.find((stage) => owners.includes(stage))!;
  return { verdict: "send_back", to, failed };
}

export * from "./package";

/** A reviewer reports observations. Only routeReview decides what happens next. */
export const ReviewAnswer = z.strictObject({
  scores: ReviewScores,
  confident: z.boolean(),
  originalityIn: z.enum(["script", "visuals"]),
  thumbnail: z.int().min(1).max(3),
  summary: z.string().trim().min(1),
});
export type ReviewAnswer = z.infer<typeof ReviewAnswer>;
