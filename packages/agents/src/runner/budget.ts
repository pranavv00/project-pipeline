import { DAY } from "@studio/core";
import { sumBrandAgentUsage, sumVideoAgentUsage, type Queryable } from "@studio/db";
import type { AgentRequest, BudgetPolicy } from "./types";

/** Claim the video and brand budgets until the attempt's usage commits. */
export async function lockBudgets(tx: Queryable, scope: AgentRequest<unknown>["scope"]) {
  // Canonicalize UUIDs before hashing so case variants share a lock.
  // Acquire in a fixed order, using distinct lock namespaces. A hash collision
  // only serializes unrelated callers. Lock the brand before sampling the UTC
  // day so a caller queued across midnight charges the day it actually starts.
  if (scope.brandId) {
    await tx.query("SELECT pg_advisory_xact_lock(1, hashtext($1::uuid::text))", [scope.brandId]);
  }
  if (scope.videoId) {
    await tx.query("SELECT pg_advisory_xact_lock(2, hashtext($1::uuid::text))", [scope.videoId]);
  }
}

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
  startedAt: Date,
): Promise<string | undefined> {
  if (scope.videoId) {
    const share = scope.chapters ?? 1;
    const maxTokens = policy.maxTokensPerVideo * share;
    const maxMillis = policy.maxMillisPerVideo * share;
    const used = await sumVideoAgentUsage(db, scope.videoId);
    if (used.tokens >= maxTokens) {
      return `video ${scope.videoId} has used ${used.tokens} of ${maxTokens} tokens`;
    }
    if (used.durationMs >= maxMillis) {
      return `video ${scope.videoId} has used ${used.durationMs} of ${maxMillis} ms`;
    }
  }
  if (scope.brandId && !scope.chapters) {
    const now = startedAt.getTime();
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
