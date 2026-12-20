import { ArtifactId, ReviewScores, VideoId, minScore, type ReworkStage } from "@studio/core";
import type { Queryable } from "./client";

/**
 * Stored reviews. A review belongs to one package artifact, so a rebuilt
 * package starts with no review. The state writer reads this table before it
 * lets a video through the review gate.
 */

export type ReviewVerdict = "pass" | "send_back" | "needs_human";

export interface NewReview {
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
                          send_back_to, summary, reviewer, created_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, coalesce($10::timestamptz, now()))
     ON CONFLICT (video_id, attempt) DO NOTHING
     RETURNING id`,
    [
      review.videoId,
      review.attempt,
      review.packageArtifactId,
      JSON.stringify(scores),
      minScore(scores),
      review.verdict,
      review.sendBackTo ?? null,
      review.summary,
      review.reviewer,
      review.at ?? null,
    ],
  );
  return rows.length > 0;
}

/** Every review of a video, oldest first. */
export async function listReviews(db: Queryable, videoId: VideoId): Promise<Review[]> {
  const { rows } = await db.query<ReviewRow>(
    `SELECT id, video_id, attempt, package_artifact_id, scores, min_score, verdict,
            send_back_to, summary, reviewer, created_at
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
    createdAt: new Date(row.created_at),
  }));
}

/**
 * True when a review is stored for the newest package of the video. This is
 * the fact behind `videos.review_on_file`: the state writer checks it here,
 * in the database, and does not take a caller's word for it.
 */
export async function hasReviewOfCurrentPackage(db: Queryable, videoId: VideoId): Promise<boolean> {
  const { rows } = await db.query<{ found: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM reviews r
        WHERE r.video_id = $1
          AND r.package_artifact_id = (
                SELECT a.id FROM artifacts a
                 WHERE a.video_id = $1 AND a.kind = 'package' AND a.variant = ''
                 ORDER BY a.version DESC LIMIT 1)
     ) AS found`,
    [videoId],
  );
  return rows[0]?.found ?? false;
}
