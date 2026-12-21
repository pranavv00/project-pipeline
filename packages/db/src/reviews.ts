import {
  redact,
  ArtifactId,
  ReviewScores,
  VideoId,
  minScore,
  PASS_SCORE,
  type ReworkStage,
  type PublishMode,
} from "@studio/core";
import type { Queryable } from "./client";

/**
 * Stored reviews. A review belongs to one package artifact, so a rebuilt
 * package starts with no review. The state writer reads this table before it
 * lets a video through the review gate.
 */

export type ReviewVerdict = "pass" | "send_back" | "needs_human";

export type ReviewerKind = "fixture" | "live" | "operator" | "unknown";

export interface NewReview {
  /** Offline fixtures are the only default. A live review must opt in to both fields. */
  mode?: PublishMode;
  reviewerKind?: ReviewerKind;
  videoId: VideoId;
  /** 1 for the first review of this video, 2 for the next, and so on. */
  attempt: number;
  /** The package this review looked at. */
  packageArtifactId: ArtifactId;
  scores: ReviewScores;
  verdict: ReviewVerdict;
  sendBackTo?: ReworkStage;
  summary: string;
  /** The reviewing agent's model, or "operator" for a sign-off by hand. */
  reviewer: string;
  at?: Date;
}

export interface Review extends Omit<NewReview, "at" | "sendBackTo"> {
  mode: PublishMode;
  reviewerKind: ReviewerKind;
  id: string;
  sendBackTo: ReworkStage | null;
  minScore: number;
  createdAt: Date;
}

interface ReviewRow {
  id: string;
  video_id: string;
  attempt: number;
  package_artifact_id: string;
  scores: unknown;
  min_score: number;
  verdict: ReviewVerdict;
  send_back_to: ReworkStage | null;
  summary: string;
  reviewer: string;
  mode: PublishMode;
  reviewer_kind: ReviewerKind;
  created_at: Date;
}

/**
 * Stores one review. Saving the same attempt again changes nothing and
 * returns false, so a retried review activity records once.
 */
export async function saveReview(db: Queryable, review: NewReview): Promise<boolean> {
  const scores = ReviewScores.parse(review.scores);
  const { rows } = await db.query(
    `INSERT INTO reviews (video_id, attempt, package_artifact_id, scores, min_score, verdict,
                          send_back_to, summary, reviewer, mode, reviewer_kind, created_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, coalesce($12::timestamptz, now()))
     ON CONFLICT (video_id, attempt) DO NOTHING
     RETURNING id`,
    [
      review.videoId,
      review.attempt,
      review.packageArtifactId,
      JSON.stringify(redact(scores)),
      minScore(scores),
      review.verdict,
      review.sendBackTo ?? null,
      redact(review.summary),
      redact(review.reviewer),
      review.mode ?? "dry_run",
      review.reviewerKind ?? "fixture",
      review.at ?? null,
    ],
  );
  return rows.length > 0;
}

/** Every review of a video, oldest first. */
export async function listReviews(db: Queryable, videoId: VideoId): Promise<Review[]> {
  const { rows } = await db.query<ReviewRow>(
    `SELECT id, video_id, attempt, package_artifact_id, scores, min_score, verdict,
            send_back_to, summary, reviewer, mode, reviewer_kind, created_at
       FROM reviews WHERE video_id = $1 ORDER BY attempt`,
    [videoId],
  );
  return rows.map((row) => ({
    id: row.id,
    videoId: VideoId.parse(row.video_id),
    attempt: row.attempt,
    packageArtifactId: ArtifactId.parse(row.package_artifact_id),
    scores: ReviewScores.parse(row.scores),
    minScore: row.min_score,
    verdict: row.verdict,
    sendBackTo: row.send_back_to,
    summary: row.summary,
    reviewer: row.reviewer,
    mode: row.mode,
    reviewerKind: row.reviewer_kind,
    createdAt: new Date(row.created_at),
  }));
}

/** The id of the video's newest package artifact, or undefined if it has none yet. */
export async function latestPackageId(
  db: Queryable,
  videoId: VideoId,
): Promise<ArtifactId | undefined> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id
       FROM artifacts
      WHERE video_id = $1 AND kind = 'package' AND variant = ''
      ORDER BY version DESC
      LIMIT 1`,
    [videoId],
  );
  return rows[0] ? ArtifactId.parse(rows[0].id) : undefined;
}

/** Default for entry points that do not receive a publisher context. */
export function publishingMode(): PublishMode {
  return process.env.PUBLISH_MODE === "live" ? "live" : "dry_run";
}

/** Check the newest assessment even when a subsequent operator sign-off is present. */
export async function hasReviewOfCurrentPackage(
  db: Queryable,
  videoId: VideoId,
  options: { passing?: boolean; mode?: PublishMode } = {},
): Promise<boolean> {
  const { rows } = await db.query<{ found: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM reviews r JOIN artifacts pkg ON pkg.id=r.package_artifact_id
        WHERE r.video_id = $1
          AND NOT pkg.invalidated
          AND r.attempt=(SELECT max(attempt) FROM reviews WHERE video_id=$1)
          AND (NOT $2::boolean OR (
            r.verdict='pass' AND r.min_score >= $3 AND ($4 <> 'live' OR r.mode='live')
            AND EXISTS (
              SELECT 1 FROM reviews independent
              WHERE independent.video_id=r.video_id
                AND independent.attempt=(SELECT max(attempt) FROM reviews
                  WHERE video_id=$1 AND reviewer_kind <> 'operator')
                AND independent.package_artifact_id=pkg.id
                AND independent.verdict='pass' AND independent.min_score >= $3
                AND ($4 <> 'live' OR (independent.mode='live' AND independent.reviewer_kind='live'))
            )
          ))
          AND NOT EXISTS (
            SELECT 1 FROM jsonb_each(pkg.content->'renders') ref
            WHERE (ref.value->>'id') IS DISTINCT FROM (
              SELECT a.id::text FROM artifacts a
              WHERE a.video_id=$1 AND a.kind='render' AND a.variant=ref.value->>'aspect'
              ORDER BY a.version DESC LIMIT 1)
              OR EXISTS (SELECT 1 FROM artifacts a WHERE a.id::text=ref.value->>'id' AND a.invalidated)
          )
          AND r.package_artifact_id = (
                SELECT a.id FROM artifacts a
                 WHERE a.video_id = $1 AND a.kind = 'package' AND a.variant = ''
                 ORDER BY a.version DESC LIMIT 1)
     ) AS found`,
    [videoId, options.passing ?? false, PASS_SCORE, options.mode ?? publishingMode()],
  );
  return rows[0]?.found ?? false;
}
