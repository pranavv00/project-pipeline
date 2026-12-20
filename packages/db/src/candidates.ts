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

export async function upsertCandidate(db: Queryable, brandId: BrandId, item: SourceItem, at: Date) {
  const { rows } = await db.query<Poll>(
    `INSERT INTO candidates AS c
       (brand_id, source, source_item_id, url, title, summary, author, author_id,
        published_at, duration_sec, stats, polled_at, first_seen_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $12)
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
    ],
  );
  const row = rows[0];
  if (!row) return undefined;
  if (item.stats.views !== undefined)
    await db.query(
      `INSERT INTO view_history VALUES ($1,$2,$3)
     ON CONFLICT (candidate_id,polled_at) DO UPDATE SET views=excluded.views`,
      [row.id, at, item.stats.views],
    );
  return {
    candidateId: row.id,
    prevStats: row.prev_stats,
    prevPolledAt: row.prev_polled_at,
    verdict: row.verdict,
  };
}

export async function authorHistory(db: Queryable, brandId: BrandId, item: SourceItem, at: Date) {
  if (!item.authorId || !item.publishedAt) return [];
  const { rows } = await db.query<{ views: number; ageHours: number }>(
    `SELECT DISTINCT ON (c.source_item_id) h.views,
     extract(epoch FROM h.polled_at-c.published_at)/3600 AS "ageHours"
     FROM candidates c JOIN view_history h ON h.candidate_id=c.id
     WHERE c.brand_id=$1 AND c.source=ANY($2::text[]) AND c.author_id=$3 AND c.source_item_id<>$4
     AND h.polled_at <= $5 AND c.published_at < h.polled_at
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

export async function saveScores(
  db: Queryable,
  id: CandidateId,
  scores: CandidateScores,
  embedding: readonly number[],
  method: OutlierMethod,
  at: Date,
) {
  await db.query(
    `UPDATE candidates SET outlier_score=$2, velocity=$3, fit=$4, novelty=$5, score=$6,
                           embedding=$7::vector, outlier_method=$8
     WHERE id=$1 AND polled_at=$9`,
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
}

export async function setCandidateVerdict(
  db: Queryable,
  id: CandidateId,
  verdict: Verdict,
  reason: string,
  by: string,
  at: Date,
) {
  await db.query(
    `UPDATE candidates SET verdict=$2,verdict_reason=$3,verdict_by=$4,verdict_at=$5 WHERE id=$1
     AND ($4 <> 'scout' OR (verdict <> 'approved' AND polled_at=$5))`,
    [id, verdict, reason, by, at],
  );
}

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
    `SELECT id,polled_at,prev_stats,prev_polled_at,verdict,verdict_reason,verdict_by,outlier_method,
     jsonb_strip_nulls(jsonb_build_object('source',source,'sourceItemId',source_item_id,'title',title,'url',url,
     'summary',summary,'author',author,'authorId',author_id,
     'publishedAt',to_char(published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
     'durationSec',duration_sec,'stats',stats)) AS item,
     CASE WHEN score IS NOT NULL THEN jsonb_build_object(
     'outlier',outlier_score,'velocity',velocity,'fit',fit,'novelty',novelty,'total',score) END AS scores
     FROM candidates WHERE brand_id=$1 ORDER BY score DESC NULLS LAST,source,source_item_id`,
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

export async function recordItemsRead(
  db: Queryable,
  brandId: BrandId,
  day: string,
  source: SourceKind,
  ids: string[],
) {
  await db.query(
    `INSERT INTO scout_reads SELECT $1,$2,$3,unnest($4::text[]) ON CONFLICT DO NOTHING`,
    [brandId, day, source, ids],
  );
}

export async function itemsRead(db: Queryable, brandId: BrandId, day: string) {
  return (
    await db.query<{ source: SourceKind; itemsRead: number }>(
      `SELECT source,count(*) AS "itemsRead" FROM scout_reads WHERE brand_id=$1 AND day=$2 GROUP BY source ORDER BY source`,
      [brandId, day],
    )
  ).rows;
}

export interface BreakerState {
  failures: number;
  retryAt: Date | null;
}
export async function loadBreaker(db: Queryable, brandId: BrandId, source: SourceKind) {
  await db.query(
    "INSERT INTO scout_breakers (brand_id,source) VALUES ($1,$2) ON CONFLICT DO NOTHING",
    [brandId, source],
  );
  return (
    await db.query<BreakerState>(
      'SELECT failures,retry_at AS "retryAt" FROM scout_breakers WHERE brand_id=$1 AND source=$2 FOR UPDATE',
      [brandId, source],
    )
  ).rows[0]!;
}

export async function saveBreaker(
  db: Queryable,
  brandId: BrandId,
  source: SourceKind,
  state: BreakerState,
) {
  await db.query(
    `INSERT INTO scout_breakers VALUES ($1,$2,$3,$4) ON CONFLICT (brand_id,source)
     DO UPDATE SET failures=excluded.failures,retry_at=excluded.retry_at`,
    [brandId, source, state.failures, state.retryAt],
  );
}

export async function nearestTopics(
  db: Queryable,
  brandId: BrandId,
  embedding: readonly number[],
  limit = 1,
) {
  return (
    await db.query<{ id: VideoId; topic: string; distance: number }>(
      `SELECT id,topic,topic_embedding <=> $2::vector AS distance
     FROM videos WHERE brand_id=$1 AND state <> 'failed' AND topic_embedding IS NOT NULL ORDER BY distance,id LIMIT $3`,
      [brandId, toVector(embedding), limit],
    )
  ).rows;
}

export const REPEAT_DISTANCE = 0.2;
export async function tryLockTopic(
  db: Db,
  lock: {
    brandId: BrandId;
    topicKey: string;
    embedding: readonly number[];
    now: Date;
    expiresAt: Date;
    videoId?: VideoId;
  },
) {
  if (lock.expiresAt <= lock.now) return false;
  return db.transaction(async (tx) => {
    // Different keys can still collide by cosine distance. Serialize the check and insert together.
    await tx.exec("LOCK TABLE topic_locks IN SHARE ROW EXCLUSIVE MODE");
    await tx.query("DELETE FROM topic_locks WHERE expires_at <= $1", [lock.now]);
    const { rows } = await tx.query<{ brand_id: BrandId; topic_key: string }>(
      `SELECT brand_id,topic_key FROM topic_locks
     WHERE topic_key=$1 OR embedding <=> $2::vector <= $3`,
      [lock.topicKey, toVector(lock.embedding), REPEAT_DISTANCE],
    );
    if (rows.length)
      return rows.every((r) => r.brand_id === lock.brandId && r.topic_key === lock.topicKey);
    await tx.query(
      `INSERT INTO topic_locks (topic_key,brand_id,embedding,locked_at,expires_at,video_id)
     VALUES ($1,$2,$3::vector,$4,$5,$6)`,
      [
        lock.topicKey,
        lock.brandId,
        toVector(lock.embedding),
        lock.now,
        lock.expiresAt,
        lock.videoId ?? null,
      ],
    );
    return true;
  });
}
