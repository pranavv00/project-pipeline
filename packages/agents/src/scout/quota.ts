import { z } from "zod";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { HOUR, type Clock } from "@studio/core";
import type { Db, Queryable } from "@studio/db";
import type { PostClient } from "./http";
import type { HttpResponse } from "./types";

export interface Ledger {
  db: Db;
  clock: Clock;
  project?: string;
}

// A source deadline also stops a slow pagination loop from spending on subsequent pages.
export const pollDeadline = new AsyncLocalStorage<AbortSignal>();
export class Unconfigured extends Error {}
export class Limited extends Error {
  constructor(readonly until: Date) {
    super("HTTP 429");
  }
}

async function lock(tx: Queryable, bucket: string) {
  await tx.query("INSERT INTO research_windows(bucket) VALUES ($1) ON CONFLICT DO NOTHING", [
    bucket,
  ]);
  return (
    await tx.query<{ retry_at: Date | null }>(
      "SELECT retry_at FROM research_windows WHERE bucket=$1 FOR UPDATE",
      [bucket],
    )
  ).rows[0]?.retry_at;
}

/** Count every attempted tag, including lookups that timed out after reaching Meta. */
export async function reserveTag({ db, clock }: Ledger, account: string, tag: string) {
  const now = clock.now();
  return db.transaction(async (tx) => {
    await lock(tx, "tags:" + account);
    const kind = "tag:" + tag.toLowerCase();
    const { rows } = await tx.query<{ kind: string }>(
      `SELECT DISTINCT kind FROM quota_ledger WHERE scope='research' AND scope_id=$1 AND kind LIKE 'tag:%' AND at > $2`,
      [account, new Date(+now - 168 * HOUR)],
    );
    // Repeating a tag does not extend Meta's seven-day timer.
    // 2026-12-21 https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/hashtag-search/
    if (rows.some((r) => r.kind === kind)) return true;
    if (rows.length >= 30) return false;
    await tx.query(
      "INSERT INTO quota_ledger(scope,scope_id,kind,ref,units,at) VALUES ('research',$1,$2,$3,0,$4)",
      [account, kind, randomUUID(), now],
    );
    return true;
  });
}

// Checked 2026-12-21 https://docs.x.com/x-api/fundamentals/rate-limits
// https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki
// https://developers.facebook.com/docs/graph-api/overview/rate-limiting/
// https://developers.google.com/youtube/data/reference/rest/v3/errors
function windowEnd(response: HttpResponse, now: Date, midnight: Date) {
  const h = new Headers(response.headers);
  const retry = h.get("retry-after");
  const epoch = Number(h.get("x-rate-limit-reset")) * 1000;
  const relative = Number(h.get("x-ratelimit-reset")) * 1000;
  const wait = retry ? (/^\d+$/.test(retry) ? +now + Number(retry) * 1000 : Date.parse(retry)) : 0;
  let meta = false;
  let regain = 0;
  const telemetry = z.object({
    call_count: z.number().optional(),
    total_time: z.number().optional(),
    total_cputime: z.number().optional(),
    estimated_time_to_regain_access: z.number().optional(),
  });
  try {
    const app = telemetry.parse(JSON.parse(h.get("x-app-usage") ?? "{}"));
    const businesses = z
      .record(z.string(), z.array(telemetry))
      .parse(JSON.parse(h.get("x-business-use-case-usage") ?? "{}"));
    for (const usage of [app, ...Object.values(businesses).flat()]) {
      regain = Math.max(regain, usage.estimated_time_to_regain_access ?? 0);
      meta ||=
        regain > 0 ||
        Math.max(usage.call_count ?? 0, usage.total_time ?? 0, usage.total_cputime ?? 0) >= 95;
    }
  } catch {
    /* Ignore malformed optional telemetry. */
  }
  const exhausted = [
    "x-rate-limit-remaining",
    "x-ratelimit-remaining",
    "x-app-limit-24hour-remaining",
    "x-user-limit-24hour-remaining",
  ].some((k) => h.has(k) && Number(h.get(k)) <= 0);
  const reset = Math.max(
    wait || 0,
    +now + regain * 60000,
    epoch || 0,
    +now + (relative || 0),
    Number(h.get("x-app-limit-24hour-reset")) * 1000 || 0,
    Number(h.get("x-user-limit-24hour-reset")) * 1000 || 0,
  );
  if (response.status === 403 && /quotaExceeded|dailyLimitExceeded/.test(response.body))
    return midnight;
  if (
    response.status === 429 ||
    exhausted ||
    meta ||
    (response.status >= 400 &&
      /rateLimitExceeded|userRateLimitExceeded|"code"\s*:\s*(4|9|17|32|613)\b/.test(response.body))
  )
    return new Date(
      Number.isFinite(reset) && reset > +now && reset <= 8640000000000000
        ? reset
        : +now + (meta ? HOUR : 15 * 60000),
    );
}

/** Reserve before dispatch, serializing workers sharing the same project or connected account. */
export async function requestWithin(
  ledger: Ledger,
  bucket: string,
  limit: number,
  send: () => Promise<HttpResponse>,
) {
  pollDeadline.getStore()?.throwIfAborted();
  const { db, clock } = ledger;
  const now = clock.now();
  const yt = bucket === "youtube";
  const zone =
    yt || bucket === "youtube_search" || bucket === "cse" ? "America/Los_Angeles" : "UTC";
  const scope = yt ? "youtube_project" : "research";
  const id = yt ? ledger.project || "default" : bucket;
  const midnight = await db.transaction(async (tx) => {
    const until = await lock(tx, bucket);
    if (until && until > now) throw new Limited(until);
    const { rows } = await tx.query<{ spent: number; reset: Date }>(
      `WITH boundary AS (SELECT date_trunc('day',$1::timestamptz AT TIME ZONE $2) AS start)
 SELECT (start + interval '1 day') AT TIME ZONE $2 AS reset,
 (SELECT coalesce(sum(units),0) FROM quota_ledger WHERE scope=$3 AND scope_id=$4 AND kind <> 'videos.insert' AND at >= (start AT TIME ZONE $2)) AS spent FROM boundary`,
      [now, zone, scope, id],
    );
    const { spent, reset } = rows[0]!;
    if (spent >= limit) throw new Limited(reset);
    if (bucket.startsWith("ig:")) {
      const usage = await tx.query<{ n: number; first: Date }>(
        "SELECT count(*) AS n,min(at) AS first FROM quota_ledger WHERE scope='research' AND scope_id=$1 AND at>$2",
        [id, new Date(+now - HOUR)],
      );
      if (usage.rows[0]!.n >= 200) throw new Limited(new Date(+usage.rows[0]!.first + HOUR));
    }
    await tx.query(
      "INSERT INTO quota_ledger(scope,scope_id,kind,ref,units,at) VALUES ($1,$2,'scout',$3,1,$4)",
      [scope, id, randomUUID(), now],
    );
    return reset;
  });
  pollDeadline.getStore()?.throwIfAborted();
  const response = await send();
  const until = windowEnd(response, clock.now(), midnight);
  if (until) {
    await db.query("UPDATE research_windows SET retry_at=greatest(retry_at,$2) WHERE bucket=$1", [
      bucket,
      until,
    ]);
    if (response.status >= 400) throw new Limited(until);
  }
  if (response.status >= 400 && /"code"\s*:\s*(190|10)\b/.test(response.body))
    throw new Error("HTTP 401");
  return response;
}

/** Meter each page and OAuth exchange, including failed requests. */
export function metered(
  http: PostClient,
  ledger: Ledger,
  bucket: string,
  limit: number,
): PostClient {
  return {
    get: (url, options) =>
      bucket === "youtube" && new URL(url).pathname.endsWith("/search")
        ? requestWithin(ledger, "youtube_search", 100, () => http.get(url, options))
        : requestWithin(ledger, bucket, limit, () => http.get(url, options)),
    post: (url, body, headers) =>
      requestWithin(ledger, bucket, limit, () => http.post(url, body, headers)),
  };
}
