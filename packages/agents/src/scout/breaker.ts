import { MINUTE, SourceItem } from "@studio/core";
import { loadBreaker, saveBreaker, type Brand } from "@studio/db";
import type { ResearchSource, ScoutDeps, SourceReport } from "./types";

export const COOLDOWN_MS = 15 * MINUTE;
export const SOURCE_TIMEOUT_MS = 10000;

export async function pollSource(
  { db, clock, log }: ScoutDeps,
  brand: Brand,
  source: ResearchSource,
  timeoutMs = SOURCE_TIMEOUT_MS,
): Promise<{ report: SourceReport; items: SourceItem[] }> {
  const kind = source.kind;
  const empty = (status: SourceReport["status"], error?: string) => ({
    report: { source: kind, status, itemsRead: 0, ...(error ? { error } : {}) },
    items: [],
  });
  let configurationFailed = false;
  try {
    if (!source.isConfigured(brand)) return empty("not_configured");
  } catch {
    configurationFailed = true;
  }

  const allowed = await db.transaction(async (tx) => {
    const state = await loadBreaker(tx, brand.id, kind);
    if (!state.retryAt) return true;
    const now = clock.now();
    if (state.retryAt > now) return false;
    // Lease the half-open call under the row lock. A crashed worker cannot block it forever.
    await saveBreaker(tx, brand.id, kind, {
      ...state,
      retryAt: new Date(now.getTime() + timeoutMs + 1000),
    });
    return true;
  });
  if (!allowed) return empty("skipped_breaker_open");

  let timer: NodeJS.Timeout | undefined;
  let items: SourceItem[] = [];
  let error: string | undefined;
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
      throw new Error("Invalid source data");
  } catch (e) {
    error =
      e === timeout
        ? timeout.message
        : e instanceof Error && /^HTTP \d{3}$/.test(e.message)
          ? e.message
          : "Source poll failed";
    log.warn("Scout poll failed", { source: kind, brandId: brand.id, error });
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
  if (error) return empty("failed", error);
  return { report: { source: kind, status: "ok", itemsRead: items.length }, items };
}
