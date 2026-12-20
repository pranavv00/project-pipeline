import { HOUR, type BrandId, type Platform, type VideoId } from "@studio/core";
import type { Queryable } from "./client";
import type { Checkpoint, LearningScope } from "./metrics";

interface Reading {
  publicationId: string;
  videoId: VideoId;
  platform: Platform;
  slotRule: "configured" | "results" | "operator";
  slotSample: number | null;
  timely: boolean | null;
  title: string;
  published: Date;
  day: string;
  week: string;
  checkpoint: Checkpoint | null;
  captured: Date | null;
  views: number | null;
  previous: Date | null;
  previousViews: number | null;
  median: number | null;
  sample: number | null;
}

/**
 * Age is elapsed hours since public release. Views are the latest available cumulative
 * count at or before 'at'. VPH is the change since the preceding count divided by actual
 * elapsed hours (zero at release for the first reading). Missing counts stay null, as do
 * rates for counter resets or empty intervals. Compare only the latest reading, taken
 * in hour 24, 72 or 168, to the median of all on-time readings at that checkpoint,
 * including this post, even if peers have since aged. No multiple before 24h, with
 * fewer than ten observations, a late reading or a zero median.
 * https://www.postgresql.org/docs/current/functions-aggregate.html
 */
export async function postResults(db: Queryable, scope: LearningScope, at: Date) {
  const { rows } = await db.query<Reading>(
    `
    WITH posts AS (
      SELECT p.id AS "publicationId", v.id AS "videoId", p.platform,
        p.slot_rule AS "slotRule",p.slot_sample AS "slotSample",
        coalesce((
          SELECT t.variants->>(CASE WHEN t.second_start<=$3 THEN 1 ELSE 0 END) FROM variant_tests t
          WHERE t.publication_id=p.id AND t.mode=p.mode AND t.kind='title' AND t.first_start <= $3
          ORDER BY t.created_at DESC LIMIT 1
        ),a.content->>'title',v.topic) AS title, p.published_at AS published,
        p.published_at AT TIME ZONE (b.profile->>'timezone') AS local_time
      FROM publications p JOIN videos v ON v.id=p.video_id JOIN brands b ON b.id=v.brand_id
      LEFT JOIN artifacts a ON a.id=p.package_id AND a.video_id=v.id
      WHERE v.brand_id=$1 AND p.mode=$2 AND p.status='confirmed' AND p.published_at <= $3
    ), samples AS (
      SELECT p.*,m.checkpoint,m.captured_at AS captured,(m.stats->>'views')::bigint AS views,
        floor(extract(epoch FROM m.captured_at-p.published)/3600) =
          CASE m.checkpoint WHEN '24h' THEN 24 WHEN '72h' THEN 72 WHEN '7d' THEN 168 END AS timely
      FROM posts p LEFT JOIN metrics m ON m.publication_id=p."publicationId"
        AND m.captured_at BETWEEN p.published AND $3 AND jsonb_typeof(m.stats->'views')='number'
    ), cohorts AS (
      SELECT platform,checkpoint,count(*) AS sample,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY views) AS median
      FROM samples WHERE timely GROUP BY platform,checkpoint
    ), latest AS (
      SELECT DISTINCT ON ("publicationId") *,
        lead(captured) OVER w AS previous, lead(views) OVER w AS "previousViews"
      FROM samples WINDOW w AS (PARTITION BY "publicationId" ORDER BY captured DESC,checkpoint)
      ORDER BY "publicationId", captured DESC,checkpoint
    )
    SELECT l.*,to_char(local_time,'YYYY-MM-DD') AS day,
      to_char(date_trunc('week',local_time),'YYYY-MM-DD') AS week,c.sample,c.median
    FROM latest l LEFT JOIN cohorts c USING(platform,checkpoint)
    ORDER BY published DESC,"publicationId"`,
    [scope.brandId, scope.mode, at],
  );
  return rows.map((r) => {
    const elapsed = r.captured ? (+r.captured - +(r.previous ?? r.published)) / HOUR : 0;
    const delta = r.views === null ? null : r.views - (r.previousViews ?? 0);
    const timely = r.timely;
    const median = timely && (r.sample ?? 0) >= 10 ? r.median : null;
    return {
      publicationId: r.publicationId,
      videoId: r.videoId,
      title: r.title,
      platform: r.platform,
      slotRule: r.slotRule,
      slotSample: r.slotSample,
      publishedAt: r.published.toISOString(),
      day: r.day,
      week: r.week,
      ageHours: (+at - +r.published) / HOUR,
      capturedAt: r.captured?.toISOString() ?? null,
      checkpoint: r.checkpoint,
      views: r.views,
      viewsPerHour: delta !== null && delta >= 0 && elapsed > 0 ? delta / elapsed : null,
      median,
      sample: timely ? r.sample : null,
      multiple: r.views !== null && median ? r.views / median : null,
    };
  });
}
export type PostResult = Awaited<ReturnType<typeof postResults>>[number];

// Totals credit each post's latest count once to its local release day or Monday.
// These are publication cohorts. Sparse counters cannot tell us when views occurred.
function totals(posts: PostResult[], period: "day" | "week") {
  const groups = new Map<
    string,
    { start: string; platform: Platform; posts: number; measured: number; views: number | null }
  >();
  for (const post of posts) {
    const key = post[period] + post.platform;
    const row = groups.get(key) ?? {
      start: post[period],
      platform: post.platform,
      posts: 0,
      measured: 0,
      views: null,
    };
    row.posts++;
    if (post.views !== null) {
      row.measured++;
      row.views = (row.views ?? 0) + post.views;
    }
    groups.set(key, row);
  }
  return [...groups.values()];
}

/** Return one mode's grid, comparable extremes and per-platform local calendar cohorts. */
export async function brandResults(db: Queryable, scope: LearningScope, at: Date) {
  const posts = await postResults(db, scope, at);
  const ranked = posts.filter((p) => p.multiple !== null).sort((a, b) => b.multiple! - a.multiple!);
  return {
    posts,
    best: ranked[0] ?? null,
    worst: ranked.at(-1) ?? null,
    daily: totals(posts, "day"),
    weekly: totals(posts, "week"),
  };
}

/** Switch advice for future bookings without moving existing reservations. */
export async function setResultSlots(db: Queryable, brandId: BrandId, enabled: boolean) {
  return (
    (await db.query("UPDATE brands SET use_result_slots=$2 WHERE id=$1", [brandId, enabled]))
      .rowCount === 1
  );
}
