import { DAY, type Clock } from "@studio/core";
import { sumBrandAgentUsage, sumVideoAgentUsage, type Queryable } from "@studio/db";
import type { AgentRequest, BudgetPolicy } from "./types";

/**
 * Why the scope may not start another run, or undefined when it may.
 *
 * The brand's day is the UTC day. A brand in India rolls over at 05:30 local
 * time, which is fine for a daily cap.
 */
export async function overBudgetReason(
  db: Queryable,
  policy: BudgetPolicy,
  scope: AgentRequest<unknown>["scope"],
  clock: Clock,
): Promise<string | undefined> {
  if (scope.videoId) {
    const used = await sumVideoAgentUsage(db, scope.videoId);
    if (used.tokens >= policy.maxTokensPerVideo) {
      return `video ${scope.videoId} has used ${used.tokens} of ${policy.maxTokensPerVideo} tokens`;
    }
    if (used.durationMs >= policy.maxMillisPerVideo) {
      return `video ${scope.videoId} has used ${used.durationMs} of ${policy.maxMillisPerVideo} ms`;
    }
  }
  if (scope.brandId) {
    const now = clock.now().getTime();
    const from = new Date(now - (now % DAY));
    const used = await sumBrandAgentUsage(db, scope.brandId, {
      from,
      to: new Date(from.getTime() + DAY),
    });
    if (used.tokens >= policy.maxTokensPerBrandDay) {
      return `brand ${scope.brandId} has used ${used.tokens} of ${policy.maxTokensPerBrandDay} tokens today`;
    }
  }
  return undefined;
}
