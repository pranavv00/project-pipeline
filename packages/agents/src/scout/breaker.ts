import { AsyncLocalStorage } from "node:async_hooks";
import { MINUTE, SourceItem, SourceKind } from "@studio/core";
import {
  loadBreaker,
  saveBreaker,
  recordItemsRead,
  upsertCandidate,
  type Brand,
  type PollErrorCategory,
} from "@studio/db";
import { Limited, Unconfigured, pollDeadline } from "./quota";
import { classifyPollError } from "./http";
import type { ResearchSource, ScoutDeps, SourceReport } from "./types";

// Breakers use text keys in SQL, independently of the candidate enum.
// Collectors keep their own key so a block never disables an official source.
export function breakerKey(source: ResearchSource) {
  return (source.tier === "collector" ? "collector:" + source.kind : source.kind) as SourceKind;
}

/** Tracks the breaker key already reserved by pollSource so collectors avoid double-counting. */
export const breakerHeld = new AsyncLocalStorage<string>();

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
  const media = new Map<string, string>();
  const { report, items } = await attempt(deps, brand, source, timeoutMs, media);
  const finishedAt = clock.now();
  const unique = new Map(items.map((item) => [item.sourceItemId, item]));
  const observations = await db.transaction(async (tx) => {
    const rows = [];
    if (unique.size)
      await recordItemsRead(tx, brand.id, day, source.kind as SourceKind, [...unique.keys()]);
    for (const item of unique.values()) {
      const row = await upsertCandidate(tx, brand.id, item, startedAt);
      if (!row) continue;
      if (row.isNew) report.newItems++;
      else report.refreshedItems++;
      rows.push({ ...row, item });
    }
    const result = await tx.query<{ id: number }>(
      `INSERT INTO scout_polls
       (brand_id,day,source,started_at,finished_at,status,fetched,new_items,refreshed_items,error_category,origin,tier)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [
        brand.id,
        day,
        source.kind,
        startedAt,
        finishedAt,
        report.status,
        items.length,
        report.newItems,
        report.refreshedItems,
        report.errorCategory,
        report.origin,
        report.tier,
      ],
    );
    report.duplicateItems = items.length - report.newItems - report.refreshedItems;
    report.lastSuccessAt =
      (
        await tx.query<{ last: Date | null }>(
          "SELECT max(finished_at) AS last FROM scout_polls WHERE brand_id=$1 AND source=$2 AND tier=$3 AND status='ok'",
          [brand.id, source.kind, report.tier],
        )
      ).rows[0]?.last?.toISOString() ?? null;
    return { rows, pollId: result.rows[0]!.id };
  });
  return {
    report,
    items,
    observations: observations.rows,
    pollId: observations.pollId,
    media,
    day,
  };
}

async function attempt(
  { db, clock, log }: ScoutDeps,
  brand: Brand,
  source: ResearchSource,
  timeoutMs: number,
  media: Map<string, string>,
): Promise<{ report: SourceReport; items: SourceItem[] }> {
  const key = breakerKey(source);
  const kind = source.kind as SourceKind;
  const outcome = (
    status: SourceReport["status"],
    items: SourceItem[] = [],
    errorCategory: PollErrorCategory | null = null,
  ) => ({
    report: {
      source: source.kind,
      origin: source.origin ?? "live",
      tier: source.tier ?? "official",
      watched: 0,
      duplicateItems: 0,
      lastSuccessAt: null,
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
    const state = await loadBreaker(tx, brand.id, key);
    if (!state.retryAt) return true;
    const now = clock.now();
    if (state.retryAt > now) return false;
    // Reserve the sole half-open trial under the row lock. Let it expire just after
    // the request deadline so another worker can recover if this one crashes.
    await saveBreaker(tx, brand.id, key, {
      ...state,
      retryAt: new Date(now.getTime() + timeoutMs + 1000),
    });
    return true;
  });
  if (!allowed) return outcome("skipped_breaker_open");

  let timer: NodeJS.Timeout | undefined;
  let items: SourceItem[] = [];
  let error: PollErrorCategory | null = null;
  let reset: Date | undefined;
  const completed: SourceItem[] = [];
  const controller = new AbortController();
  const timeout = new Error("Source timed out");
  try {
    if (configurationFailed) throw new Error("Configuration failed");
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(timeout), timeoutMs);
    });
    const raw = await Promise.race([
      pollDeadline.run(controller.signal, () =>
        breakerHeld.run(key, () => source.poll(brand, media, completed)),
      ),
      deadline,
    ]).catch((e: unknown) => {
      if (!(e instanceof Limited)) throw e;
      reset = e.until;
      error = "rate_limited";
      return completed;
    });
    const native = SourceKind.safeParse(kind).success;
    const validated = SourceItem.array().parse(raw);
    if (
      validated.some(
        (i) =>
          (native
            ? i.source !== kind
            : i.source !== "rss" || !i.sourceItemId.startsWith(kind + ":")) ||
          (i.stats.views !== undefined && !Number.isSafeInteger(i.stats.views)) ||
          Object.values(i).some((v) => typeof v === "string" && v.includes("\0")),
      )
    )
      throw new SyntaxError("Invalid source data");
    items = validated;
  } catch (e) {
    // Never forward source messages or parser diagnostics, which may contain response text.
    if (e instanceof Unconfigured) return outcome("not_configured");
    error = e === timeout ? "timeout" : classifyPollError(e);
    log.warn("Scout poll failed", { source: key, brandId: brand.id, errorCategory: error });
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  await db.transaction(async (tx) => {
    const state = await loadBreaker(tx, brand.id, key);
    const failures = error ? state.failures + 1 : 0;
    await saveBreaker(tx, brand.id, key, {
      failures,
      retryAt:
        reset ??
        (failures >= 3 || error === "not_authorised" || error === "rate_limited"
          ? new Date(clock.now().getTime() + COOLDOWN_MS)
          : null),
    });
  });
  if (error) return outcome("failed", items, error);
  return outcome("ok", items);
}
