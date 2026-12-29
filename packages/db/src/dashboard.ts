import {
  SOURCE_KINDS,
  releaseTargets,
  type ActiveState,
  type AutonomyMode,
  type BrandId,
  type HoldReason,
  type Platform,
  type PublishMode,
  type ReviewScores,
  type VideoId,
  type VideoState,
} from "@studio/core";
import type { Brand } from "./brands";
import type { Queryable } from "./client";
import type { Account } from "./accounts";
import { quotaUsed } from "./quota";
import type { Publication } from "./publications";

interface BoardRow {
  id: VideoId;
  brand_id: BrandId;
  topic: string;
  state: VideoState;
  held_from: ActiveState | null;
  hold_reason: HoldReason | null;
  state_detail: string | null;
  updated_at: Date;
  freshness_deadline: Date | null;
  source: string | null;
  verdict_reason: string | null;
  candidate_url: string | null;
  score: number | null;
  velocity: number | null;
  outlier_score: number | null;
  activity: string | null;
  detail: string | null;
  progress_at: Date | null;
  revision: number;
  package_id: string | null;
  reviewed: boolean;
  thumbnail: string | null;
  render: string | null;
  sensitive: boolean;
  /** A clip the operator filmed, rather than a video made from an idea. */
  filmed: boolean;
}
interface Attempt {
  video_id: VideoId;
  attempt: number;
  scores: ReviewScores;
  summary: string;
  verdict: string;
  package_artifact_id: string;
}
type Outcome = Pick<
  Publication,
  | "id"
  | "video_id"
  | "platform"
  | "status"
  | "status_reason"
  | "slot_at"
  | "confirmed_at"
  | "slot_reason"
> & {
  platform_url: string | null;
  today: boolean;
  /** The newest metrics reading, if one was captured: the post's first numbers. */
  first: { checkpoint: string; stats: Record<string, number> } | null;
};

/**
 * Where a post `p` can be watched. A live YouTube post's address follows from its id. An Instagram
 * address cannot be worked out, so it is there only when it was stored. A dry-run post is nowhere.
 */
export const POST_URL = `CASE WHEN p.mode='live' THEN coalesce(p.platform_url,
 CASE WHEN p.platform='youtube' THEN 'https://www.youtube.com/watch?v='||p.platform_post_id END) END`;

/** Active work and today's confirmations, including split outcomes on a single video. */
export async function readBoard(db: Queryable, mode: PublishMode, now: Date) {
  const outcomes = (
    await db.query<Outcome>(
      `
 WITH posts AS (
 SELECT p.id,p.video_id,p.platform,p.status,p.status_reason,p.slot_at,p.slot_reason,p.confirmed_at,${POST_URL} AS platform_url,
 p.status='confirmed' AND p.confirmed_at <= $2 AND
 (p.confirmed_at AT TIME ZONE (b.profile->>'timezone'))::date =
 ($2::timestamptz AT TIME ZONE (b.profile->>'timezone'))::date AS today
 FROM publications p JOIN accounts a ON a.id=p.account_id JOIN brands b ON b.id=a.brand_id
 WHERE p.mode=$1)
 SELECT posts.*,(SELECT jsonb_build_object('checkpoint',m.checkpoint,'stats',m.stats) FROM metrics m
 WHERE m.publication_id=posts.id AND m.captured_at<=$2 ORDER BY m.captured_at DESC LIMIT 1) AS first
 FROM posts WHERE video_id IN (
 SELECT video_id FROM posts WHERE today OR status NOT IN ('confirmed','cancelled'))
 ORDER BY slot_at`,
      [mode, now],
    )
  ).rows;
  const rows = (
    await db.query<BoardRow>(
      `
 SELECT v.id,v.brand_id,v.topic,v.state,v.held_from,v.hold_reason,coalesce(v.state_detail,(SELECT detail FROM delivery_holds WHERE video_id=v.id)) AS state_detail,v.updated_at,v.freshness_deadline,
 v.sensitive,v.origin='footage' AS filmed,c.source,c.verdict_reason,c.url AS candidate_url,c.score,c.velocity,c.outlier_score,g.activity,g.detail,g.updated_at AS progress_at,
 (SELECT max(id) FROM video_events WHERE video_id=v.id) AS revision,
 pkg.id AS package_id,v.review_on_file AND EXISTS(SELECT FROM reviews r WHERE r.video_id=v.id AND r.package_artifact_id=pkg.id) AS reviewed,
 (SELECT id FROM artifacts WHERE video_id=v.id AND kind='thumbnail' AND storage_key IS NOT NULL ORDER BY created_at DESC LIMIT 1) AS thumbnail,
 (SELECT id FROM artifacts WHERE video_id=v.id AND kind='render' AND storage_key IS NOT NULL ORDER BY created_at DESC LIMIT 1) AS render
 FROM videos v LEFT JOIN candidates c ON c.id=v.candidate_id LEFT JOIN video_progress g ON g.video_id=v.id
 LEFT JOIN LATERAL (SELECT id FROM artifacts WHERE video_id=v.id AND kind='package' AND variant='' ORDER BY version DESC LIMIT 1) pkg ON true
 WHERE v.state NOT IN ('measured','failed','published','scheduled') OR v.id=ANY($1::uuid[])
 OR (v.state='scheduled' AND NOT EXISTS(SELECT FROM publications p WHERE p.video_id=v.id AND p.mode<>$2))
 ORDER BY v.updated_at,v.id`,
      [outcomes.map((p) => p.video_id), mode],
    )
  ).rows;
  const reviews = (
    await db.query<Attempt>(`SELECT video_id,attempt,scores,summary,verdict,package_artifact_id
 FROM reviews WHERE video_id IN (SELECT id FROM videos WHERE state='needs_human') ORDER BY attempt DESC`)
  ).rows;
  return rows.map((row) => ({
    ...row,
    posts: outcomes.filter((p) => p.video_id === row.id),
    reviews: reviews.filter((r) => r.video_id === row.id),
    targets: row.held_from
      ? releaseTargets({
          heldFrom: row.held_from,
          holdReason: row.hold_reason,
          reviewOnFile: row.reviewed,
        })
      : [],
  }));
}
export type BoardCard = Awaited<ReturnType<typeof readBoard>>[number];

/**
 * What one brand's research read and found on its own day: every source it polled, with the latest
 * outcome distinct from the last success, and each item with the editor's ruling, if it got one.
 */
export async function readResearch(db: Queryable, brand: Brand, now: Date) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: brand.profile.timezone }).format(now);
  const polls = (
    await db.query<{
      source: string;
      last_ok: Date | null;
      statuses: string[] | null;
      success: boolean;
      fetched: number;
      fresh: number;
      refreshed: number;
    }>(
      `
 SELECT source,max(finished_at) FILTER(WHERE status='ok') AS last_ok,
 (SELECT array_agg(status) FROM (SELECT DISTINCT ON (tier) status FROM scout_polls t
 WHERE t.brand_id=$1 AND t.day=$2 AND t.finished_at<=$3 AND t.source=p.source
 ORDER BY tier,finished_at DESC,id DESC) latest) AS statuses,
 bool_or(day=$2 AND status='ok') AS success,
 sum(fetched) FILTER(WHERE day=$2) AS fetched,sum(new_items) FILTER(WHERE day=$2) AS fresh,
 sum(refreshed_items) FILTER(WHERE day=$2) AS refreshed
 FROM scout_polls p WHERE brand_id=$1 AND day<=$2 AND finished_at<=$3 GROUP BY source ORDER BY source`,
      [brand.id, day, now],
    )
  ).rows;
  const s = brand.profile.sources;
  const configured: Record<string, unknown> = {
    youtube_channel: s.youtubeChannels.length,
    youtube_chart: s.youtubeChart,
    rss: s.rssFeeds.length,
    reddit: s.subreddits.length,
    hackernews: s.hackerNews,
    instagram: s.instagramAccounts.length,
  };
  // The scout also polls search, news and social feeds, which are not candidate kinds of their own.
  const feeds = polls.map((p) => p.source).filter((s) => !(s in configured));
  const sources = [...SOURCE_KINDS, ...feeds].map((source) => {
    const p = polls.find((row) => row.source === source);
    // One source can be read in two ways. It answered if either of them did.
    const latest = p?.statuses ?? [];
    const status =
      latest.length && latest.every((s) => s === "not_configured")
        ? "Not configured"
        : !latest.length && !configured[source]
          ? "Not configured"
          : latest.length && !latest.includes("ok")
            ? "Unavailable"
            : !p?.success
              ? "No successful check today"
              : !p.fresh
                ? "No new items"
                : "New items";
    return {
      source,
      status,
      read: p?.fetched ?? 0,
      fresh: p?.fresh ?? 0,
      refreshed: p?.refreshed ?? 0,
      last: p?.last_ok,
      success: p?.success,
    };
  });
  const run = (
    await db.query<{ status: string; stop: string | null }>(
      `SELECT status,result#>>'{stopped,detail}' AS stop FROM research_runs WHERE brand_id=$1 AND day=$2`,
      [brand.id, day],
    )
  ).rows[0];
  const ideas = (
    await db.query<{
      id: string;
      title: string;
      source: string;
      score: number | null;
      verdict: string;
      reason: string | null;
      seen: Date;
      ruled: Date | null;
      state: string | null;
    }>(
      `
 SELECT c.id,c.title,CASE WHEN c.source='rss' THEN coalesce(substring(c.source_item_id FROM '^(x|linkedin|google|google_news|google_trends):'),c.source) ELSE c.source END AS source,c.score,c.verdict,coalesce(c.verdict_reason,v.state_detail) AS reason,c.first_seen_at AS seen,
 CASE WHEN c.verdict IN ('approved','rejected') AND c.verdict_by<>'scout' THEN c.verdict_at END AS ruled,v.state
 FROM candidates c LEFT JOIN videos v ON c.id=v.candidate_id WHERE c.brand_id=$1 ORDER BY seen DESC`,
      [brand.id],
    )
  ).rows;
  return { sources, ideas, run, day };
}

/** Resolve configured wall times, booked slots and channel receipts in the publisher's mode. */
export async function readChannels(db: Queryable, brand: Brand, mode: PublishMode, now: Date) {
  const zone = brand.profile.timezone;
  const [slots, accounts] = await Promise.all([
    db
      .query<{
        platform: Platform;
        time: string;
        at: Date;
        today: boolean;
        status: string | null;
        video_id: VideoId | null;
      }>(
        `
 WITH days AS (SELECT ($1::timestamptz AT TIME ZONE $2)::date+n AS day,n FROM generate_series(0,7) n),
 times AS (SELECT s->>'platform' AS platform,s->>'time' AS time,day+(s->>'time')::time AS wall,n=0 AS today FROM days
 CROSS JOIN jsonb_array_elements($3::jsonb) s WHERE s->'days' @> to_jsonb(extract(dow FROM day)::int))
 SELECT t.platform,t.time,t.wall AT TIME ZONE $2 AS at,t.today,p.status,p.video_id FROM times t
 LEFT JOIN accounts a ON a.brand_id=$4 AND a.platform=t.platform
 LEFT JOIN publications p ON p.account_id=a.id AND p.mode=$5 AND p.slot_at=t.wall AT TIME ZONE $2 AND p.status NOT IN ('failed','cancelled')
 WHERE (t.wall AT TIME ZONE $2) AT TIME ZONE $2=t.wall ORDER BY at`,
        [now, zone, JSON.stringify(brand.profile.postingSlots), brand.id, mode],
      )
      .then((r) => r.rows),
    db
      .query<
        Pick<
          Account,
          | "id"
          | "platform"
          | "status"
          | "status_reason"
          | "last_health_check_at"
          | "token_obtained_at"
          | "token_expires_at"
          | "external_id"
          | "mode"
        > & { last: Date | null; total: number; cap: number | null }
      >(
        `
 SELECT a.id,a.platform,a.mode,a.status,a.status_reason,a.last_health_check_at,a.token_obtained_at,a.token_expires_at,a.external_id,
 (a.health->>'limit')::int AS cap,max(p.confirmed_at) AS last,
 count(p.id) FILTER(WHERE (p.confirmed_at AT TIME ZONE $3)::date=($4::timestamptz AT TIME ZONE $3)::date) AS total
 FROM accounts a LEFT JOIN publications p ON p.account_id=a.id AND p.mode=$2 AND p.status='confirmed' AND p.confirmed_at<=$4
 WHERE a.brand_id=$1 GROUP BY a.id`,
        [brand.id, mode, zone, now],
      )
      .then((r) => r.rows),
  ]);
  return Promise.all(
    (["youtube", "instagram"] as const).map(async (platform) => {
      const existing = accounts.find((a) => a.platform === platform);
      const account = existing?.mode === mode ? existing : undefined;
      const times = slots.filter((s) => s.platform === platform);
      const youtube = platform === "youtube";
      const used = await quotaUsed(
        db,
        {
          scope: youtube ? "youtube_project" : "instagram_account",
          id: (mode === "live" ? "" : "dry:") + (youtube ? "default" : (account?.id ?? "none")),
        },
        now,
      );
      return {
        platform,
        account,
        otherMode: existing && !account,
        used,
        last: existing?.last,
        total: existing?.total ?? 0,
        slots: times.filter((s) => s.today),
        next: times.find((s) => s.at > now),
      };
    }),
  );
}

/** Surface open incidents and the last publisher tick, never a synthetic online signal. */
export async function readSignals(db: Queryable, mode: PublishMode) {
  const heartbeat = (
    await db.query<{ updated_at: Date }>("SELECT updated_at FROM service_flags WHERE key=$1", [
      "publisher_heartbeat:" + mode,
    ])
  ).rows[0]?.updated_at;
  const alerts = (
    await db.query<{ id: string; name: string | null; message: string; platform: string | null }>(
      `SELECT x.id,b.name,x.message,a.platform FROM alerts x LEFT JOIN brands b ON b.id=x.brand_id LEFT JOIN accounts a ON a.id=x.account_id WHERE x.acknowledged_at IS NULL AND (a.mode IS NULL OR a.mode=$1) ORDER BY x.created_at DESC`,
      [mode],
    )
  ).rows;
  return { heartbeat, alerts };
}

/** Compare like checkpoints and exact recorded versions across the last 30 days of live posts. */
export async function readPerformance(db: Queryable, now: Date) {
  return (
    await db.query<{
      style_id: string | null;
      brand_id: BrandId;
      name: string;
      style_version: string | null;
      platform: string;
      checkpoint: string;
      videos: number;
      views: number;
    }>(
      `
 SELECT v.style_id,b.id AS brand_id,b.name,p.style_version,p.platform,m.checkpoint,count(DISTINCT v.id) AS videos,
 round(avg((m.stats->>'views')::numeric)) AS views
 FROM metrics m JOIN publications p ON p.id=m.publication_id JOIN videos v ON v.id=p.video_id JOIN brands b ON b.id=v.brand_id
 WHERE p.mode='live' AND p.status='confirmed' AND p.confirmed_at BETWEEN $1::timestamptz-interval '30 days' AND $1 AND m.captured_at<=$1
 AND m.stats->>'views' ~ '^[0-9]+$' GROUP BY v.style_id,b.id,p.style_version,p.platform,m.checkpoint ORDER BY b.name,p.platform,m.checkpoint`,
      [now],
    )
  ).rows;
}

/** Match the agent runner's recorded system note headers without returning prompts or raw outputs. */
export async function readNoteUses(db: Queryable, path: string) {
  return (
    await db.query<{
      id: string;
      started_at: Date;
      role: string;
      mode: string;
      status: string;
      topic: string | null;
      decision: string | null;
    }>(
      `
 SELECT r.id,r.started_at,r.role,r.mode,r.status,v.topic,coalesce(r.output->>'reason',r.output->>'summary',r.output->>'verdict') AS decision
 FROM agent_runs r LEFT JOIN videos v ON v.id=r.video_id
 WHERE strpos(r.input->>'system','--- note: '||$1||' ---')>0 OR r.input->'noteIds' ? $1
 ORDER BY r.started_at DESC LIMIT 10`,
      [path.replace(/\.md$/, "")],
    )
  ).rows;
}

/** Persist an explicit operator choice without changing any existing video. */
export async function setBrandAutonomy(db: Queryable, id: BrandId, mode: AutonomyMode, at: Date) {
  const result = await db.query(
    "UPDATE brands SET autonomy_mode=$2,updated_at=$3 WHERE id=$1 RETURNING id",
    [id, mode, at],
  );
  if (!result.rows.length) throw new Error("Unknown brand");
}

/** Reconnect only an offline channel paused manually. Live recovery requires OAuth. */
export async function resumeDemoAccount(db: Queryable, account: Account, at: Date) {
  const result = await db.query(
    `UPDATE accounts SET status='active',status_reason=NULL,updated_at=$2
 WHERE id=$1 AND mode='dry_run' AND status='paused' AND status_reason='Paused by operator' RETURNING id`,
    [account.id, at],
  );
  if (!result.rows.length) throw new Error("Cannot resume this account");
  await db.query(
    "UPDATE alerts SET acknowledged_at=$2 WHERE account_id=$1 AND dedupe_key=$3 AND acknowledged_at IS NULL",
    [account.id, at, "paused:" + account.id],
  );
}

export interface MeasuredPost {
  id: string;
  video_id: VideoId;
  topic: string;
  platform: Platform;
  style_version: string | null;
  published_at: Date | null;
  /** Readings keyed by checkpoint; missing keys have not been captured yet. */
  readings: Partial<
    Record<"24h" | "72h" | "7d", { captured: string; stats: Record<string, number> }>
  >;
}

/**
 * Learning records for one brand in exactly one publish mode. Callers pass the mode they are
 * labelling, so dry-run results can never be read as live performance.
 */
export async function readLearning(db: Queryable, brandId: BrandId, mode: PublishMode, now: Date) {
  const posts = (
    await db.query<MeasuredPost>(
      `
 SELECT p.id,p.video_id,v.topic,p.platform,p.style_version,p.published_at,
 coalesce(jsonb_object_agg(m.checkpoint,jsonb_build_object('captured',m.captured_at,'stats',m.stats))
   FILTER (WHERE m.id IS NOT NULL),'{}') AS readings
 FROM publications p JOIN videos v ON v.id=p.video_id
 LEFT JOIN metrics m ON m.publication_id=p.id AND m.captured_at<=$3
 WHERE v.brand_id=$1 AND p.mode=$2 AND p.status='confirmed' AND p.published_at<=$3
 GROUP BY p.id,v.topic ORDER BY p.published_at DESC,p.platform LIMIT 30`,
      [brandId, mode, now],
    )
  ).rows;
  const lessons = (
    await db.query<{
      id: string;
      statement: string;
      platform: string | null;
      evidence_count: number;
      created_at: Date;
    }>(
      `
 SELECT id,statement,evidence->>'platform' AS platform,evidence_count,created_at FROM lessons
 WHERE brand_id=$1 AND created_at<=$3 AND (CASE WHEN $2='live'
   THEN coalesce(mode,'live')='live' AND status='active' ELSE mode='dry_run' END)
 ORDER BY created_at DESC,id`,
      [brandId, mode, now],
    )
  ).rows;
  const experiments = (
    await db.query<{
      id: string;
      platform: Platform;
      variable: string;
      metric: string;
      arms: { label: string; videos: string[] }[];
      started_at: Date;
      finished_at: Date | null;
      result: { winner: string | null; videos: string[] } | null;
    }>(
      `
 SELECT id,platform,variable,metric,arms,started_at,finished_at,result FROM learning_experiments
 WHERE brand_id=$1 AND mode=$2 AND started_at<=$3
 ORDER BY finished_at IS NULL DESC,coalesce(finished_at,started_at) DESC LIMIT 5`,
      [brandId, mode, now],
    )
  ).rows;
  return { mode, posts, lessons, experiments };
}

/**
 * A cheap fingerprint of everything the console shows live. The browser polls it and refreshes
 * the page only when it changes, so a quiet board costs one small query every few seconds.
 */
export async function readLiveStamp(db: Queryable, mode: PublishMode) {
  const row = (
    await db.query<{ stamp: string; heartbeat: Date | null }>(
      `SELECT concat_ws(':',
 (SELECT max(id) FROM video_events),
 (SELECT max(updated_at) FROM videos),
 (SELECT max(updated_at) FROM video_progress),
 (SELECT max(updated_at) FROM publications WHERE mode=$1),
 (SELECT max(captured_at) FROM metrics),
 (SELECT max(updated_at) FROM accounts),
 (SELECT max(updated_at) FROM brands),
 (SELECT count(*) FROM alerts WHERE acknowledged_at IS NULL),
 (SELECT max(updated_at) FROM system_flags WHERE key='publishing_paused'),
 (SELECT max(finished_at) FROM scout_polls)) AS stamp,
 (SELECT updated_at FROM service_flags WHERE key='publisher_heartbeat:'||$1) AS heartbeat`,
      [mode],
    )
  ).rows[0]!;
  return { stamp: row.stamp, heartbeat: row.heartbeat };
}

export interface VideoEventRow {
  id: string;
  at: Date;
  type: string;
  from_state: string | null;
  to_state: string;
  actor: string;
  detail: string | null;
}

/**
 * Everything the detail panel shows for one video: the newest script, scene plan, renders,
 * package, every review attempt, its publications with their latest reading, and the event
 * history. Publications are read in one publish mode only.
 */
export async function readVideoDetail(db: Queryable, id: string, mode: PublishMode) {
  const video = (
    await db.query<{
      id: VideoId;
      brand_id: BrandId;
      topic: string;
      angle: string | null;
      state: VideoState;
      held_from: ActiveState | null;
      hold_reason: string | null;
      state_detail: string | null;
      sensitive: boolean;
      freshness_deadline: Date | null;
      created_at: Date;
      updated_at: Date;
      style: string | null;
      source: string | null;
      candidate_url: string | null;
      candidate_title: string | null;
      verdict_reason: string | null;
      score: number | null;
      outlier_score: number | null;
      velocity: number | null;
      activity: string | null;
      progress_detail: string | null;
      progress_at: Date | null;
    }>(
      `SELECT v.id,v.brand_id,v.topic,v.angle,v.state,v.held_from,v.hold_reason,v.state_detail,v.sensitive,
 v.freshness_deadline,v.created_at,v.updated_at,s.name AS style,c.source,c.url AS candidate_url,c.title AS candidate_title,
 c.verdict_reason,c.score,c.outlier_score,c.velocity,g.activity,g.detail AS progress_detail,g.updated_at AS progress_at
 FROM videos v LEFT JOIN styles s ON s.id=v.style_id LEFT JOIN candidates c ON c.id=v.candidate_id
 LEFT JOIN video_progress g ON g.video_id=v.id WHERE v.id=$1`,
      [id],
    )
  ).rows[0];
  if (!video) return undefined;
  const artifacts = (
    await db.query<{
      id: string;
      kind: string;
      variant: string;
      version: number;
      content: unknown;
      has_media: boolean;
      created_at: Date;
    }>(
      `SELECT DISTINCT ON (kind,variant) id,kind,variant,version,content,storage_key IS NOT NULL AS has_media,created_at
 FROM artifacts WHERE video_id=$1 AND kind IN ('brief','script','scene_plan','render','package','thumbnail')
 ORDER BY kind,variant,version DESC,created_at DESC`,
      [id],
    )
  ).rows;
  const reviews = (
    await db.query<{
      attempt: number;
      reviewer: string;
      verdict: string;
      summary: string;
      scores: ReviewScores;
      package_artifact_id: string;
      created_at: Date;
    }>(
      `SELECT attempt,reviewer,verdict,summary,scores,package_artifact_id,created_at FROM reviews
 WHERE video_id=$1 ORDER BY attempt DESC`,
      [id],
    )
  ).rows;
  const publications = (
    await db.query<{
      id: string;
      platform: Platform;
      status: string;
      status_reason: string | null;
      slot_at: Date;
      slot_reason: string | null;
      confirmed_at: Date | null;
      platform_url: string | null;
      first: { checkpoint: string; stats: Record<string, number> } | null;
    }>(
      `SELECT p.id,p.platform,p.status,p.status_reason,p.slot_at,p.slot_reason,p.confirmed_at,${POST_URL} AS platform_url,
 (SELECT jsonb_build_object('checkpoint',m.checkpoint,'stats',m.stats) FROM metrics m WHERE m.publication_id=p.id
 ORDER BY m.captured_at DESC LIMIT 1) AS first
 FROM publications p WHERE p.video_id=$1 AND p.mode=$2 ORDER BY p.platform`,
      [id, mode],
    )
  ).rows;
  const events = (
    await db.query<VideoEventRow>(
      `SELECT id::text,at,event->>'type' AS type,from_state,to_state,actor,detail FROM video_events
 WHERE video_id=$1 ORDER BY video_events.id DESC LIMIT 60`,
      [id],
    )
  ).rows;
  const pick = (kind: string) => artifacts.find((a) => a.kind === kind);
  return {
    video,
    brief: pick("brief")?.content ?? null,
    script: pick("script")?.content ?? null,
    scenes: pick("scene_plan")?.content ?? null,
    pkg: pick("package") ?? null,
    renders: artifacts
      .filter((a) => a.kind === "render" && a.has_media)
      .map((a) => ({ id: a.id, variant: a.variant, version: a.version })),
    thumbnail: artifacts.find((a) => a.kind === "thumbnail" && a.has_media)?.id ?? null,
    reviews,
    publications,
    events,
  };
}
export type VideoDetail = NonNullable<Awaited<ReturnType<typeof readVideoDetail>>>;

/**
 * What the console shell shows on every screen, in one round trip: the live fingerprint, the
 * publisher heartbeat, and how many videos need the operator (held videos, plus videos with a
 * held or failed post in this mode).
 */
export async function readShell(db: Queryable, mode: PublishMode) {
  const [live, waiting] = await Promise.all([
    readLiveStamp(db, mode),
    db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM videos v WHERE v.state='needs_human' OR EXISTS(
 SELECT FROM publications p WHERE p.video_id=v.id AND p.mode=$1 AND p.status IN ('held','failed'))`,
      [mode],
    ),
  ]);
  return { ...live, waiting: waiting.rows[0]?.n ?? 0 };
}

/** Every video that was not rejected, newest first, for the command palette's search. */
export async function readPaletteVideos(db: Queryable) {
  return (
    await db.query<{ id: VideoId; topic: string; brand: string; state: VideoState }>(
      `SELECT v.id,v.topic,b.name AS brand,v.state FROM videos v JOIN brands b ON b.id=v.brand_id
 WHERE v.state<>'failed' ORDER BY v.updated_at DESC LIMIT 300`,
    )
  ).rows;
}

/**
 * Today's posting slots for several brands in one query, with each slot's booked post and the
 * account's status. The slot strip needs only this, so it skips readChannels' quota and history.
 */
export async function readTodaySlots(db: Queryable, brands: Brand[], mode: PublishMode, now: Date) {
  if (brands.length === 0) return [];
  const input = brands.map((b) => ({
    id: b.id,
    zone: b.profile.timezone,
    slots: b.profile.postingSlots,
  }));
  return (
    await db.query<{
      brand_id: Brand["id"];
      platform: Platform;
      time: string;
      at: Date;
      status: string | null;
      video_id: VideoId | null;
      account: Account["status"] | null;
    }>(
      `
 WITH b AS (SELECT x->>'id' AS id,x->>'zone' AS zone,x->'slots' AS slots FROM jsonb_array_elements($1::jsonb) x),
 t AS (SELECT b.id,b.zone,s->>'platform' AS platform,s->>'time' AS time,($2::timestamptz AT TIME ZONE b.zone)::date+(s->>'time')::time AS wall
 FROM b CROSS JOIN jsonb_array_elements(b.slots) s
 WHERE s->'days' @> to_jsonb(extract(dow FROM ($2::timestamptz AT TIME ZONE b.zone)::date)::int))
 SELECT t.id AS brand_id,t.platform,t.time,t.wall AT TIME ZONE t.zone AS at,p.status,p.video_id,
 CASE WHEN a.mode=$3 THEN a.status END AS account FROM t
 LEFT JOIN accounts a ON a.brand_id::text=t.id AND a.platform=t.platform
 LEFT JOIN publications p ON p.account_id=a.id AND p.mode=$3 AND p.slot_at=t.wall AT TIME ZONE t.zone AND p.status NOT IN ('failed','cancelled')
 WHERE (t.wall AT TIME ZONE t.zone) AT TIME ZONE t.zone=t.wall ORDER BY at`,
      [JSON.stringify(input), now, mode],
    )
  ).rows;
}
