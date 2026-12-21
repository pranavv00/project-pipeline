import { randomUUID } from "node:crypto";
import {
  CandidateId,
  CandidateScores,
  SourceItem,
  type BrandId,
  type SourceKind,
  type VideoId,
} from "@studio/core";
import { toVector, type Db, type Queryable } from "./client";

type Verdict = "pending" | "shortlisted" | "approved" | "rejected";
export type OutlierMethod = "history" | "growth_curve" | null;

interface Poll {
  id: CandidateId;
  prev_stats: SourceItem["stats"] | null;
  prev_polled_at: Date | null;
  verdict: Verdict;
}

/** Insert or refresh a source item, returning undefined for an older observation. */
export async function upsertCandidate(db: Queryable, brandId: BrandId, item: SourceItem, at: Date) {
  // A proposed ID survives only an insert, even when concurrent polls have identical timestamps.
  const proposedId = randomUUID();
  const { rows } = await db.query<Poll>(
    `INSERT INTO candidates AS c
       (brand_id, source, source_item_id, url, title, summary, author, author_id,
        published_at, duration_sec, stats, polled_at, first_seen_at, id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $12, $13)
     ON CONFLICT (brand_id, source, source_item_id) DO UPDATE SET
       url = excluded.url, title = excluded.title, summary = excluded.summary,
       author = excluded.author, author_id = excluded.author_id,
       published_at = excluded.published_at, duration_sec = excluded.duration_sec,
       prev_stats = CASE WHEN c.polled_at = excluded.polled_at THEN c.prev_stats ELSE c.stats END,
       prev_polled_at = CASE WHEN c.polled_at = excluded.polled_at
                             THEN c.prev_polled_at ELSE c.polled_at END,
       stats = excluded.stats, polled_at = excluded.polled_at
     WHERE c.polled_at IS NULL OR c.polled_at <= excluded.polled_at
     RETURNING id, prev_stats, prev_polled_at, verdict`,
    [
      brandId,
      item.source,
      item.sourceItemId,
      item.url,
      item.title,
      item.summary ?? null,
      item.author ?? null,
      item.authorId ?? null,
      item.publishedAt ?? null,
      item.durationSec ?? null,
      JSON.stringify(item.stats),
      at,
      proposedId,
    ],
  );
  const row = rows[0];
  if (!row) return undefined;
  if (item.stats.views !== undefined)
    await db.query(
      `INSERT INTO view_history (candidate_id, polled_at, views)
       VALUES ($1, $2, $3)
       ON CONFLICT (candidate_id, polled_at) DO UPDATE
       SET views = excluded.views`,
      [row.id, at, item.stats.views],
    );
  return {
    candidateId: row.id,
    isNew: row.id === proposedId,
    prevStats: row.prev_stats,
    prevPolledAt: row.prev_polled_at,
    verdict: row.verdict,
  };
}

/** Find each other upload’s closest age sample, sharing history across YouTube sources. */
export async function authorHistory(db: Queryable, brandId: BrandId, item: SourceItem, at: Date) {
  if (!item.authorId || !item.publishedAt) return [];
  const { rows } = await db.query<{ views: number; ageHours: number }>(
    `SELECT DISTINCT ON (c.source_item_id) h.views,
            extract(epoch FROM h.polled_at - c.published_at) / 3600 AS "ageHours"
     FROM candidates c
     JOIN view_history h ON h.candidate_id = c.id
     WHERE c.brand_id = $1
       AND c.source = ANY($2::text[])
       AND c.author_id = $3
       AND c.source_item_id <> $4
       AND h.polled_at <= $5
       AND c.published_at < h.polled_at
     ORDER BY c.source_item_id,
          abs(extract(epoch FROM (h.polled_at - c.published_at) - ($5::timestamptz - $6::timestamptz))),
          h.polled_at DESC, c.id`,
    [
      brandId,
      item.source.startsWith("youtube_") ? ["youtube_channel", "youtube_chart"] : [item.source],
      item.authorId,
      item.sourceItemId,
      at,
      item.publishedAt,
    ],
  );
  return rows;
}

/** Save scores for the current poll and return its latest verdict, or undefined if stale. */
export async function saveScores(
  db: Queryable,
  id: CandidateId,
  scores: CandidateScores,
  embedding: readonly number[],
  method: OutlierMethod,
  at: Date,
) {
  const { rows } = await db.query<{ verdict: Verdict }>(
    `UPDATE candidates
     SET outlier_score = $2,
         velocity = $3,
         fit = $4,
         novelty = $5,
         score = $6,
         embedding = $7::vector,
         outlier_method = $8
     WHERE id = $1 AND polled_at = $9
     RETURNING verdict`,
    [
      id,
      scores.outlier,
      scores.velocity,
      scores.fit,
      scores.novelty,
      scores.total,
      toVector(embedding),
      method,
      at,
    ],
  );
  return rows[0]?.verdict;
}

/** Record a decision and reason, protecting approvals and newer observations from scout. */
export async function setCandidateVerdict(
  db: Queryable,
  id: CandidateId,
  verdict: Verdict,
  reason: string,
  by: string,
  at: Date,
) {
  // The scout may only rule on an item nobody has ruled on yet, and only from
  // the poll it is looking at. It can never overwrite the editor's verdict.
  await db.query(
    `UPDATE candidates
     SET verdict = $2,
         verdict_reason = $3,
         verdict_by = $4,
         verdict_at = $5
     WHERE id = $1
       AND ($4 <> 'scout' OR (verdict = 'pending' AND polled_at = $5))`,
    [id, verdict, reason, by, at],
  );
}

/** List all brand candidates by score, including decided and unscored items. */
export async function listCandidates(db: Queryable, brandId: BrandId) {
  const { rows } = await db.query<
    Poll & {
      item: unknown;
      scores: unknown;
      polled_at: Date | null;
      outlier_method: OutlierMethod;
      verdict_reason: string | null;
      verdict_by: string | null;
    }
  >(
    `SELECT id, polled_at, prev_stats, prev_polled_at, verdict, verdict_reason, verdict_by, outlier_method,
            jsonb_strip_nulls(jsonb_build_object(
              'source', source, 'sourceItemId', source_item_id,
              'title', title, 'url', url, 'summary', summary,
              'author', author, 'authorId', author_id,
              'publishedAt', to_char(published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
              'durationSec', duration_sec, 'stats', stats
            )) AS item,
            CASE WHEN score IS NOT NULL THEN jsonb_build_object(
              'outlier', outlier_score, 'velocity', velocity,
              'fit', fit, 'novelty', novelty, 'total', score
            ) END AS scores
     FROM candidates
     WHERE brand_id = $1
     ORDER BY score DESC NULLS LAST, source, source_item_id`,
    [brandId],
  );
  return rows.map((r) => ({
    candidateId: CandidateId.parse(r.id),
    item: SourceItem.parse(r.item),
    scores: CandidateScores.nullable().parse(r.scores),
    polledAt: r.polled_at,
    prevStats: r.prev_stats,
    prevPolledAt: r.prev_polled_at,
    verdict: r.verdict,
    verdictReason: r.verdict_reason,
    verdictBy: r.verdict_by,
    outlierMethod: r.outlier_method,
  }));
}

/** Count each source item once per brand-local day, including across retries. */
export async function recordItemsRead(
  db: Queryable,
  brandId: BrandId,
  day: string,
  source: SourceKind,
  ids: string[],
) {
  await db.query(
    `INSERT INTO scout_reads (brand_id, day, source, source_item_id)
     SELECT $1, $2, $3, unnest($4::text[])
     ON CONFLICT DO NOTHING`,
    [brandId, day, source, ids],
  );
}

/** Return distinct reads per source on a brand-local day. */
export async function itemsRead(db: Queryable, brandId: BrandId, day: string) {
  return (
    await db.query<{ source: SourceKind; itemsRead: number }>(
      `SELECT source, count(*) AS "itemsRead"
       FROM scout_reads
       WHERE brand_id = $1 AND day = $2
       GROUP BY source
       ORDER BY source`,
      [brandId, day],
    )
  ).rows;
}

export interface BreakerState {
  failures: number;
  retryAt: Date | null;
}
/** Initialize and lock breaker state inside the caller’s transaction. */
export async function loadBreaker(db: Queryable, brandId: BrandId, source: SourceKind) {
  await db.query(
    `INSERT INTO scout_breakers (brand_id, source)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [brandId, source],
  );
  return (
    await db.query<BreakerState>(
      `SELECT failures, retry_at AS "retryAt"
       FROM scout_breakers
       WHERE brand_id = $1 AND source = $2
       FOR UPDATE`,
      [brandId, source],
    )
  ).rows[0]!;
}

/** Persist failures and the next permitted trial time for one brand and source. */
export async function saveBreaker(
  db: Queryable,
  brandId: BrandId,
  source: SourceKind,
  state: BreakerState,
) {
  await db.query(
    `INSERT INTO scout_breakers (brand_id, source, failures, retry_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (brand_id, source) DO UPDATE
     SET failures = excluded.failures,
         retry_at = excluded.retry_at`,
    [brandId, source, state.failures, state.retryAt],
  );
}

/** Find the closest non-failed videos by cosine distance for this brand. */
export async function nearestTopics(
  db: Queryable,
  brandId: BrandId,
  embedding: readonly number[],
  limit = 1,
) {
  return (
    await db.query<{ id: VideoId; topic: string; distance: number }>(
      `SELECT id, topic, topic_embedding <=> $2::vector AS distance
       FROM videos
       WHERE brand_id = $1
         AND state <> 'failed'
         AND topic_embedding IS NOT NULL
       ORDER BY distance, id
       LIMIT $3`,
      [brandId, toVector(embedding), limit],
    )
  ).rows;
}

/** Normalize the exact-match part of a cross-brand topic reservation. */
export function topicLockKey(topic: string): string {
  return topic
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export const REPEAT_DISTANCE = 0.2;
export type TopicLockResult =
  | { acquired: true }
  | { acquired: false; holder: { brandId: BrandId; topicKey: string; sameBrand: boolean } };

/** Take a future-dated lock or identify the existing holder, even for the same brand and key. */
export async function tryLockTopic(
  db: Db,
  lock: {
    brandId: BrandId;
    topic: string;
    embedding: readonly number[];
    now: Date;
    expiresAt: Date;
    videoId?: VideoId;
  },
): Promise<TopicLockResult> {
  const topicKey = topicLockKey(lock.topic);
  if (lock.expiresAt <= lock.now) throw new RangeError("Topic lock must expire in the future");
  return db.transaction(async (tx) => {
    // Different keys can still collide by cosine distance. Serialize the check and insert together.
    await tx.exec("LOCK TABLE topic_locks IN SHARE ROW EXCLUSIVE MODE");
    await tx.query(
      `DELETE FROM topic_locks
       WHERE expires_at <= $1`,
      [lock.now],
    );
    const { rows } = await tx.query<{ brand_id: BrandId; topic_key: string }>(
      `SELECT brand_id, topic_key
       FROM topic_locks
       WHERE topic_key = $1 OR embedding <=> $2::vector <= $3
       ORDER BY (topic_key = $1) DESC, embedding <=> $2::vector, topic_key
       LIMIT 1`,
      [topicKey, toVector(lock.embedding), REPEAT_DISTANCE],
    );
    const holder = rows[0];
    if (holder) {
      return {
        acquired: false,
        holder: {
          brandId: holder.brand_id,
          topicKey: holder.topic_key,
          sameBrand: holder.brand_id === lock.brandId,
        },
      };
    }
    await tx.query(
      `INSERT INTO topic_locks (topic_key, brand_id, embedding, locked_at, expires_at, video_id)
       VALUES ($1, $2, $3::vector, $4, $5, $6)`,
      [
        topicKey,
        lock.brandId,
        toVector(lock.embedding),
        lock.now,
        lock.expiresAt,
        lock.videoId ?? null,
      ],
    );
    return { acquired: true };
  });
}

export type PollErrorCategory =
  | "timeout"
  | "http_client_error"
  | "http_server_error"
  | "rate_limited"
  | "invalid_response"
  | "not_authorised"
  | "other";

export interface ScoutPoll {
  source: SourceKind;
  startedAt: Date;
  finishedAt: Date;
  status: "ok" | "failed" | "skipped_breaker_open" | "not_configured";
  fetched: number;
  newItems: number;
  refreshedItems: number;
  errorCategory: PollErrorCategory | null;
}

/** Append one outcome, including skips and retries, on the local day the poll began. */
export async function recordScoutPoll(
  db: Queryable,
  brandId: BrandId,
  day: string,
  poll: ScoutPoll,
) {
  await db.query(
    `INSERT INTO scout_polls
       (brand_id, day, source, started_at, finished_at, status, fetched, new_items, refreshed_items, error_category)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      brandId,
      day,
      poll.source,
      poll.startedAt,
      poll.finishedAt,
      poll.status,
      poll.fetched,
      poll.newItems,
      poll.refreshedItems,
      poll.errorCategory,
    ],
  );
}

/** List a brand-local day's polls in source and start order, optionally for just one source. */
export async function listScoutPolls(
  db: Queryable,
  brandId: BrandId,
  day: string,
  source?: SourceKind,
) {
  const { rows } = await db.query<ScoutPoll>(
    `SELECT source, started_at AS "startedAt", finished_at AS "finishedAt", status, fetched,
            new_items AS "newItems", refreshed_items AS "refreshedItems", error_category AS "errorCategory"
     FROM scout_polls
     WHERE brand_id = $1 AND day = $2
       AND ($3::text IS NULL OR source = $3)
     ORDER BY source, started_at, id`,
    [brandId, day, source ?? null],
  );
  return rows;
}

/** Sum the selected local day's traffic and show each source's last success across all days. */
export async function scoutSourceSummary(db: Queryable, brandId: BrandId, day: string) {
  const { rows } = await db.query<{
    source: SourceKind;
    lastSuccessAt: Date | null;
    fetched: number;
    newItems: number;
    refreshedItems: number;
  }>(
    `SELECT source,
            max(finished_at) FILTER (WHERE status = 'ok') AS "lastSuccessAt",
            coalesce(sum(fetched) FILTER (WHERE day = $2), 0) AS fetched,
            coalesce(sum(new_items) FILTER (WHERE day = $2), 0) AS "newItems",
            coalesce(sum(refreshed_items) FILTER (WHERE day = $2), 0) AS "refreshedItems"
     FROM scout_polls
     WHERE brand_id = $1
     GROUP BY source
     ORDER BY source`,
    [brandId, day],
  );
  return rows;
}
