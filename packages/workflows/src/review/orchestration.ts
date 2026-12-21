import { redact } from "@studio/core";
import type { ReviewActivities, ReviewInput, ReviewResult } from "./types";

/** One pass through the gate. A send-back ends this run so production can resume. */
export async function reviewRendered(
  acts: ReviewActivities,
  input: ReviewInput,
): Promise<ReviewResult> {
  let stage = "Packaging";
  let pending = input;
  try {
    const pkg = await acts.buildPackage(input);
    if ("state" in pkg) return pkg;
    pending = pkg;
    stage = "Review";
    const assessment = await acts.assessVideo(pkg);
    return await acts.recordAndRoute(pkg, assessment);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failure = String(redact(stage + " failed after retries. " + message)).slice(0, 1500);
    // The pipeline forwards these three activities only. Use the same transactional
    // entry point for failures before and after a package exists.
    const held = await acts.buildPackage({ ...pending, failure });
    if ("state" in held) return held;
    throw error;
  }
}
