import {
  HOUR,
  type AccountId,
  type BrandId,
  type Platform,
  type PublishMode,
  type VideoId,
} from "@studio/core";
import type { Queryable } from "./client";

export const checkpointHours = { "24h": 24, "72h": 72, "7d": 168 } as const;
export type Checkpoint = keyof typeof checkpointHours;
export const metricNames = ["views", "likes", "comments"] as const;
export type MetricName = (typeof metricNames)[number];
export type PostStats = Partial<Record<MetricName, number>>;
export interface LearningScope {
  brandId: BrandId;
  mode: PublishMode;
}
export interface DuePost {
  publicationId: string;
  accountId: AccountId;
  postId: string;
  checkpoint: Checkpoint;
}

/** Read only the currently due snapshot. A current counter cannot reconstruct a missed earlier age. */
export async function duePosts(
  db: Queryable,
  scope: LearningScope,
  at: Date,
  publicationId?: string,
) {
  return (
    await db.query<DuePost>(
      `
    WITH due AS (
      SELECT p.id AS "publicationId", p.account_id AS "accountId", p.platform_post_id AS "postId",
        CASE WHEN p.published_at <= $3::timestamptz - interval '168 hours' THEN '7d'
             WHEN p.published_at <= $3::timestamptz - interval '72 hours' THEN '72h'
             ELSE '24h' END AS checkpoint
      FROM publications p JOIN videos v ON v.id=p.video_id
      JOIN accounts a ON a.id=p.account_id AND a.mode=p.mode
      WHERE v.brand_id=$1 AND p.mode=$2 AND p.status='confirmed'
        AND ($4::uuid IS NULL OR p.id=$4)
        AND p.platform_post_id IS NOT NULL AND p.published_at <= $3::timestamptz - interval '24 hours'
    )
    SELECT * FROM due d WHERE NOT EXISTS (
      SELECT 1 FROM metrics m WHERE m.publication_id=d."publicationId" AND m.checkpoint=d.checkpoint
    ) ORDER BY "accountId","publicationId"`,
      [scope.brandId, scope.mode, at, publicationId ?? null],
    )
  ).rows;
}

/** Preserve the first valid observation under retries and competing collectors. */
export async function saveMetric(
  db: Queryable,
  scope: LearningScope,
  post: DuePost,
  stats: PostStats,
  at: Date,
) {
  const clean: PostStats = {};
  for (const key of metricNames) {
    const n = stats[key];
    if (n !== undefined && Number.isSafeInteger(n) && n >= 0) clean[key] = n;
  }
  if (!Object.keys(clean).length) return "unavailable";
  // https://www.postgresql.org/docs/current/sql-insert.html
  const stored = await db.query(
    `INSERT INTO metrics(publication_id,checkpoint,captured_at,stats)
    SELECT p.id,$2,$3::timestamptz,$4::jsonb FROM publications p JOIN videos v ON v.id=p.video_id
    WHERE p.id=$1 AND p.status='confirmed' AND v.brand_id=$5 AND p.mode=$6
      AND p.account_id=$7 AND p.platform_post_id=$8
      AND p.published_at <= $3::timestamptz - $9::int * interval '1 hour'
    ON CONFLICT (publication_id,checkpoint) DO NOTHING`,
    [
      post.publicationId,
      post.checkpoint,
      at,
      JSON.stringify(clean),
      scope.brandId,
      scope.mode,
      post.accountId,
      post.postId,
      checkpointHours[post.checkpoint],
    ],
  );
  return stored.rowCount ? "stored" : "skipped";
}

/** Include interrupted transitions and wait for every confirmed destination, even with staggered slots. */
export async function readyToMeasure(db: Queryable, scope: LearningScope) {
  return (
    await db.query<{ id: VideoId }>(
      `SELECT v.id FROM videos v
    WHERE v.brand_id=$1 AND v.state='published'
    AND EXISTS (SELECT 1 FROM publications p WHERE p.video_id=v.id AND p.status='confirmed' AND p.mode=$2)
    AND NOT EXISTS (SELECT 1 FROM publications p
      LEFT JOIN metrics m ON m.publication_id=p.id AND m.checkpoint='7d'
      WHERE p.video_id=v.id AND p.status='confirmed' AND m.id IS NULL)
    ORDER BY v.id`,
      [scope.brandId, scope.mode],
    )
  ).rows.map((r) => r.id);
}

export interface ConfirmedPost {
  videoId: VideoId;
  topic: string;
  platform: Platform;
  style: string | null;
  published: Date;
}

/** Count confirmed posts and remember topics even before the first stats call succeeds. */
export async function confirmedPosts(db: Queryable, scope: LearningScope, at: Date) {
  return (
    await db.query<ConfirmedPost>(
      `SELECT v.id AS "videoId",v.topic,p.platform,p.style_version AS style,p.published_at AS published
     FROM publications p JOIN videos v ON v.id=p.video_id
     WHERE v.brand_id=$1 AND p.mode=$2 AND p.status='confirmed' AND p.published_at <= $3
     ORDER BY p.published_at,v.id,p.platform`,
      [scope.brandId, scope.mode, at],
    )
  ).rows;
}

export interface Observation extends LearningScope, ConfirmedPost {
  captured: Date;
  measured: boolean;
  stats: PostStats;
  checkpoint: Checkpoint;
}

/** Load one brand, publication mode and age, in chronological order with stable ties. */
export async function observations(db: Queryable, scope: LearningScope, checkpoint: Checkpoint) {
  return (
    await db.query<Observation>(
      `SELECT v.brand_id AS "brandId",p.mode,v.id AS "videoId",v.topic,
    p.platform,p.style_version AS style,p.published_at AS published,m.captured_at AS captured,
    v.state='measured' AS measured,m.stats,m.checkpoint
    FROM metrics m JOIN publications p ON p.id=m.publication_id JOIN videos v ON v.id=p.video_id
    WHERE v.brand_id=$1 AND p.mode=$2 AND m.checkpoint=$3 AND p.status='confirmed'
      AND p.published_at IS NOT NULL ORDER BY p.published_at,v.id,p.platform`,
      [scope.brandId, scope.mode, checkpoint],
    )
  ).rows;
}

/** Keep late snapshots for audit, but compare only readings from the intended hour of age. */
export function onCheckpoint(row: Observation) {
  const hours = Math.floor((+row.captured - +row.published) / HOUR);
  return hours === checkpointHours[row.checkpoint];
}

/** Median of observed values, leaving unavailable counters out of the denominator. */
export function metricMedian(rows: readonly Observation[], key: MetricName) {
  const values = rows.flatMap((r) => r.stats[key] ?? []).sort((a, b) => a - b);
  if (!values.length) return null;
  return (
    (values[Math.floor((values.length - 1) / 2)]! + values[Math.floor(values.length / 2)]!) / 2
  );
}

/** Recompute comparisons as a cohort grows, including exact ties. */
export async function metricVerdicts(db: Queryable, scope: LearningScope, checkpoint: Checkpoint) {
  const rows = (await observations(db, scope, checkpoint)).filter(onCheckpoint);
  const medians = new Map<Platform, PostStats>();
  return rows.map((row) => {
    let baseline = medians.get(row.platform);
    if (!baseline) {
      baseline = {};
      const peers = rows.filter((r) => r.platform === row.platform);
      for (const key of metricNames) baseline[key] = metricMedian(peers, key) ?? undefined;
      medians.set(row.platform, baseline);
    }
    const verdict: Partial<Record<MetricName, "above" | "below" | "equal">> = {};
    for (const key of metricNames) {
      const value = row.stats[key],
        median = baseline[key];
      if (value !== undefined && median !== undefined)
        verdict[key] = value > median ? "above" : value < median ? "below" : "equal";
    }
    return {
      videoId: row.videoId,
      platform: row.platform,
      checkpoint,
      stats: row.stats,
      baseline,
      verdict,
    };
  });
}
