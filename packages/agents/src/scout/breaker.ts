import { MINUTE, SourceItem } from "@studio/core";
import {
  loadBreaker,
  saveBreaker,
  recordItemsRead,
  recordScoutPoll,
  upsertCandidate,
  type Brand,
  type PollErrorCategory,
} from "@studio/db";
import { classifyPollError } from "./http";
import type { ResearchSource, ScoutDeps, SourceReport } from "./types";

export const COOLDOWN_MS = 15 * MINUTE;
export const SOURCE_TIMEOUT_MS = 10000;

/** Poll through the breaker and commit the outcome with any candidate updates before scoring. */
export async function pollSource(
  deps: ScoutDeps,
  brand: Brand,
  source: ResearchSource,
  timeoutMs = SOURCE_TIMEOUT_MS,
  startedAt = deps.clock.now(),
) {
  const { db, clock } = deps;
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: brand.profile.timezone }).format(
    startedAt,
  );
  const { report, items } = await attempt(deps, brand, source, timeoutMs);
  const finishedAt = clock.now();
  const unique = new Map(items.map((item) => [item.sourceItemId, item]));
  const observations = await db.transaction(async (tx) => {
    const rows = [];
    if (unique.size) await recordItemsRead(tx, brand.id, day, source.kind, [...unique.keys()]);
    for (const item of unique.values()) {
      const row = await upsertCandidate(tx, brand.id, item, startedAt);
      if (!row) continue;
      if (row.isNew) report.newItems++;
      else report.refreshedItems++;
      rows.push({ ...row, item });
    }
    await recordScoutPoll(tx, brand.id, day, {
      ...report,
      startedAt,
      finishedAt,
      fetched: items.length,
    });
    return rows;
  });
  return { report, items, observations };
}

async function attempt(
  { db, clock, log }: ScoutDeps,
  brand: Brand,
  source: ResearchSource,
  timeoutMs: number,
): Promise<{ report: SourceReport; items: SourceItem[] }> {
  const kind = source.kind;
  const outcome = (
    status: SourceReport["status"],
    items: SourceItem[] = [],
    errorCategory: PollErrorCategory | null = null,
  ) => ({
    report: {
      source: kind,
      status,
      itemsRead: items.length,
      newItems: 0,
      refreshedItems: 0,
      errorCategory,
      ...(errorCategory
        ? { error: errorCategory === "timeout" ? "Source timed out" : errorCategory }
        : {}),
    },
    items,
  });
  let configurationFailed = false;
  try {
    if (!source.isConfigured(brand)) return outcome("not_configured");
  } catch {
    configurationFailed = true;
  }

  const allowed = await db.transaction(async (tx) => {
    const state = await loadBreaker(tx, brand.id, kind);
    if (!state.retryAt) return true;
    const now = clock.now();
    if (state.retryAt > now) return false;
    // Reserve the sole half-open trial under the row lock. Let it expire just after
    // the request deadline so another worker can recover if this one crashes.
    await saveBreaker(tx, brand.id, kind, {
      ...state,
      retryAt: new Date(now.getTime() + timeoutMs + 1000),
    });
    return true;
  });
  if (!allowed) return outcome("skipped_breaker_open");

  let timer: NodeJS.Timeout | undefined;
  let items: SourceItem[] = [];
  let error: PollErrorCategory | null = null;
  const timeout = new Error("Source timed out");
  try {
    if (configurationFailed) throw new Error("Configuration failed");
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(timeout), timeoutMs);
    });
    const raw = await Promise.race([source.poll(brand), deadline]);
    items = SourceItem.array().parse(raw);
    if (
      items.some(
        (i) =>
          i.source !== kind ||
          (i.stats.views !== undefined && !Number.isSafeInteger(i.stats.views)) ||
          Object.values(i).some((v) => typeof v === "string" && v.includes("\0")),
      )
    )
      throw new SyntaxError("Invalid source data");
  } catch (e) {
    // Never forward source messages or parser diagnostics, which may contain response text.
    error = e === timeout ? "timeout" : classifyPollError(e);
    log.warn("Scout poll failed", { source: kind, brandId: brand.id, errorCategory: error });
  } finally {
    clearTimeout(timer);
  }
  await db.transaction(async (tx) => {
    const state = await loadBreaker(tx, brand.id, kind);
    const failures = error ? state.failures + 1 : 0;
    await saveBreaker(tx, brand.id, kind, {
      failures,
      retryAt: failures >= 3 ? new Date(clock.now().getTime() + COOLDOWN_MS) : null,
    });
  });
  if (error) return outcome("failed", [], error);
  return outcome("ok", items);
}
