import {
  ActiveState,
  BrandId,
  CandidateId,
  HoldReason,
  StyleId,
  VideoId,
  VideoState,
} from "@studio/core";
import { toVector, type Queryable } from "./client";

/**
 * Reads of videos, and writes to the columns that are not state.
 * A video's state is written only in `video-state.ts`.
 */

export interface Video {
  id: VideoId;
  brandId: BrandId;
  candidateId: CandidateId | null;
  styleId: StyleId | null;
  topic: string;
  angle: string | null;
  state: VideoState;
  heldFrom: ActiveState | null;
  holdReason: HoldReason | null;
  reworkCount: number;
  /** Why the video is held or how it ended, in words for the operator. */
  stateDetail: string | null;
  flagged: boolean;
  sensitive: boolean;
  priority: number;
  freshnessDeadline: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface VideoRow {
  id: string;
  brand_id: string;
  candidate_id: string | null;
  style_id: string | null;
  topic: string;
  angle: string | null;
  state: string;
  held_from: string | null;
  hold_reason: string | null;
  rework_count: number;
  state_detail: string | null;
  flagged: boolean;
  sensitive: boolean;
  priority: number;
  freshness_deadline: Date | null;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = `id, brand_id, candidate_id, style_id, topic, angle, state, held_from, hold_reason,
  rework_count, coalesce(state_detail,(SELECT detail FROM delivery_holds WHERE video_id=videos.id)) AS state_detail, flagged, sensitive, priority, freshness_deadline, created_at, updated_at`;

function toVideo(row: VideoRow): Video {
  return {
    id: VideoId.parse(row.id),
    brandId: BrandId.parse(row.brand_id),
    candidateId: row.candidate_id ? CandidateId.parse(row.candidate_id) : null,
    styleId: row.style_id ? StyleId.parse(row.style_id) : null,
    topic: row.topic,
    angle: row.angle,
    state: VideoState.parse(row.state),
    heldFrom: row.held_from ? ActiveState.parse(row.held_from) : null,
    holdReason: row.hold_reason ? HoldReason.parse(row.hold_reason) : null,
    reworkCount: row.rework_count,
    stateDetail: row.state_detail,
    flagged: row.flagged,
    sensitive: row.sensitive,
    priority: row.priority,
    freshnessDeadline: row.freshness_deadline ? new Date(row.freshness_deadline) : null,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

export async function getVideo(db: Queryable, id: VideoId): Promise<Video | undefined> {
  const { rows } = await db.query<VideoRow>(`SELECT ${COLUMNS} FROM videos WHERE id = $1`, [id]);
  return rows[0] ? toVideo(rows[0]) : undefined;
}

export interface VideoFilter {
  brandId?: BrandId;
  states?: readonly VideoState[];
  /** Only videos created at or after this time. */
  createdSince?: Date;
}

/** Videos matching the filter, most urgent first, then oldest first. */
export async function listVideos(db: Queryable, filter: VideoFilter = {}): Promise<Video[]> {
  const { rows } = await db.query<VideoRow>(
    `SELECT ${COLUMNS} FROM videos
      WHERE ($1::uuid IS NULL OR brand_id = $1)
        AND ($2::text[] IS NULL OR state = ANY($2::text[]))
        AND ($3::timestamptz IS NULL OR created_at >= $3)
      ORDER BY priority DESC, created_at, id`,
    [
      filter.brandId ?? null,
      filter.states ? [...filter.states] : null,
      filter.createdSince ?? null,
    ],
  );
  return rows.map(toVideo);
}

export interface EditorialUpdate {
  topic?: string;
  angle?: string;
  styleId?: StyleId;
  sensitive?: boolean;
  priority?: number;
  freshnessDeadline?: Date;
  topicEmbedding?: readonly number[];
}

/** Sets what the editor-in-chief decides about a video. Fields left out keep their value. */
export async function updateVideoEditorial(
  db: Queryable,
  id: VideoId,
  update: EditorialUpdate,
): Promise<void> {
  await db.query(
    `UPDATE videos
        SET topic = coalesce($2, topic),
            angle = coalesce($3, angle),
            style_id = coalesce($4, style_id),
            sensitive = coalesce($5, sensitive),
            priority = coalesce($6, priority),
            freshness_deadline = coalesce($7::timestamptz, freshness_deadline),
            topic_embedding = coalesce($8::vector, topic_embedding),
            updated_at = now()
      WHERE id = $1`,
    [
      id,
      update.topic ?? null,
      update.angle ?? null,
      update.styleId ?? null,
      update.sensitive ?? null,
      update.priority ?? null,
      update.freshnessDeadline ?? null,
      update.topicEmbedding ? toVector(update.topicEmbedding) : null,
    ],
  );
}

/** Marks a video as having had a review score under 4. It stays marked. */
export async function markVideoFlagged(db: Queryable, id: VideoId): Promise<void> {
  await db.query("UPDATE videos SET flagged = true, updated_at = now() WHERE id = $1", [id]);
}

export interface VideoProgress {
  videoId: VideoId;
  stage: string;
  activity: string;
  detail: string | null;
  startedAt: Date;
  updatedAt: Date;
}

/**
 * Says what a video's current stage is doing, for the Today board.
 * A new activity restarts the clock; repeating the same one only updates it.
 */
export async function setVideoProgress(
  db: Queryable,
  progress: { videoId: VideoId; stage: string; activity: string; detail?: string; at?: Date },
): Promise<void> {
  await db.query(
    `INSERT INTO video_progress (video_id, stage, activity, detail, started_at, updated_at)
     VALUES ($1, $2, $3, $4, coalesce($5::timestamptz, now()), coalesce($5::timestamptz, now()))
     ON CONFLICT (video_id) DO UPDATE
       SET started_at = CASE
             WHEN video_progress.stage = EXCLUDED.stage AND video_progress.activity = EXCLUDED.activity
             THEN video_progress.started_at ELSE EXCLUDED.started_at END,
           stage = EXCLUDED.stage, activity = EXCLUDED.activity, detail = EXCLUDED.detail,
           updated_at = EXCLUDED.updated_at`,
    [
      progress.videoId,
      progress.stage,
      progress.activity,
      progress.detail ?? null,
      progress.at ?? null,
    ],
  );
}

export async function getVideoProgress(
  db: Queryable,
  videoId: VideoId,
): Promise<VideoProgress | undefined> {
  const { rows } = await db.query<{
    video_id: string;
    stage: string;
    activity: string;
    detail: string | null;
    started_at: Date;
    updated_at: Date;
  }>(
    "SELECT video_id, stage, activity, detail, started_at, updated_at FROM video_progress WHERE video_id = $1",
    [videoId],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    videoId: VideoId.parse(row.video_id),
    stage: row.stage,
    activity: row.activity,
    detail: row.detail,
    startedAt: new Date(row.started_at),
    updatedAt: new Date(row.updated_at),
  };
}
