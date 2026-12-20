import type { ReviewActivities, ReviewInput, ReviewResult } from "./types";

/** One pass through the gate. A send-back ends this run so production can resume. */
export async function reviewRendered(
  acts: ReviewActivities,
  input: ReviewInput,
): Promise<ReviewResult> {
  const pkg = await acts.buildPackage(input);
  if ("state" in pkg) return pkg;
  const assessment = await acts.assessVideo(pkg);
  return acts.recordAndRoute(pkg, assessment);
}
