import { finishResearchRun, getBrandBySlug, startResearchRun } from "@studio/db";
import { brandDay, createResearchActivities } from "./research/activities";
import { researchBrandDay } from "./research/orchestration";
import type { ResearchResult } from "./research/types";
import type { Runtime } from "./runtime";

/**
 * Runs workflows in this process, with no Temporal server. The CLI and the
 * tests use this. It binds the same orchestration functions the Temporal
 * workflows bind, so the stage logic is the same code in both.
 */

export interface RetryPolicy {
  attempts: number;
  /** Wait before the second attempt. Doubles each time. */
  backoffMs: number;
}

const DEFAULT_RETRY: RetryPolicy = { attempts: 3, backoffMs: 500 };

/**
 * Gives every activity the retry a Temporal worker would give it: a thrown
 * error is tried again, a returned value is final. Activities are idempotent,
 * so trying again is safe.
 */
export function withRetries<T extends object>(
  activities: T,
  policy: RetryPolicy = DEFAULT_RETRY,
): T {
  const wrapped: Record<string, unknown> = {};
  for (const [name, activity] of Object.entries(activities)) {
    wrapped[name] = async (...args: unknown[]) => {
      let lastError: unknown;
      for (let attempt = 1; attempt <= policy.attempts; attempt++) {
        try {
          return await (activity as (...a: unknown[]) => Promise<unknown>)(...args);
        } catch (err) {
          lastError = err;
          if (attempt < policy.attempts) {
            await new Promise((resolve) =>
              setTimeout(resolve, policy.backoffMs * 2 ** (attempt - 1)),
            );
          }
        }
      }
      throw lastError;
    };
  }
  return wrapped as T;
}

export interface LocalResearchResult extends ResearchResult {
  /** True when the day's research had already been done and this call changed nothing. */
  alreadyRan: boolean;
}

/**
 * One brand's research for one day, in this process. `day` defaults to today
 * in the brand's timezone.
 *
 * A brand's research runs once per day. A second call for the same day
 * returns the first run's result and does nothing else, which is what a
 * Temporal workflow id per brand per day gives the real system. A run that
 * crashed part-way is picked up again, since every activity is idempotent.
 */
export async function runResearch(
  rt: Runtime,
  options: { brandSlug: string; day?: string; retry?: RetryPolicy },
): Promise<LocalResearchResult> {
  const brand = await getBrandBySlug(rt.db, options.brandSlug);
  if (!brand) throw new Error(`there is no brand called "${options.brandSlug}"`);
  const day = options.day ?? brandDay(rt.clock.now(), brand);

  const { run } = await startResearchRun(rt.db, brand.id, day, rt.clock.now());
  if (run.status === "done") return { ...(run.result as ResearchResult), alreadyRan: true };

  const activities = withRetries(createResearchActivities(rt), options.retry);
  const result = await researchBrandDay(activities, { brandId: brand.id, day });
  await finishResearchRun(rt.db, brand.id, day, result, rt.clock.now());
  return { ...result, alreadyRan: false };
}
