import {
  ActiveState,
  HoldReason,
  VideoId,
  VideoState,
  transition,
  type BrandId,
  type CandidateId,
  type StyleId,
  type VideoEvent,
  type VideoPosition,
} from "@studio/core";
import { toVector, type Db, type Queryable } from "./client";
import { hasReviewOfCurrentPackage } from "./reviews";

/**
 * The only code that writes a video's state.
 *
 * Every change goes through `applyVideoEvent`, which asks the state machine in
 * @studio/core whether the move is legal, writes it, and records it in
 * `video_events`. A database trigger rejects state changes made any other way,
 * and `test/state-writer-only.test.ts` fails if another file tries.
 */

export class IllegalTransitionError extends Error {
  constructor(
    readonly videoId: VideoId,
    message: string,
  ) {
    super(`video ${videoId}: ${message}`);
    this.name = "IllegalTransitionError";
  }
}

export class VideoNotFoundError extends Error {
  constructor(readonly videoId: VideoId) {
    super(`video ${videoId} does not exist`);
    this.name = "VideoNotFoundError";
  }
}

export interface ApplyOptions {
  /** Who caused the change: a stage name, "operator" or "system". */
  actor: string;
  /** Why, in words the operator can read. Shown while the video is held or after it ends. */
  detail?: string;
  /**
   * Set this from anything that can be retried. The same key is applied once;
   * a repeat returns the current position and changes nothing. It cannot be blank.
   */
  idempotencyKey?: string;
  /** Defaults to the database clock. Simulations pass their own time. */
  at?: Date;
}

export interface ApplyResult {
  position: VideoPosition;
  /** False when the idempotency key had already been applied. */
  applied: boolean;
}

interface PositionRow {
  state: string;
  held_from: string | null;
  hold_reason: string | null;
  rework_count: number;
  review_on_file: boolean;
}

const POSITION_COLUMNS = "state, held_from, hold_reason, rework_count, review_on_file";

function toPosition(row: PositionRow): VideoPosition {
  const state = VideoState.parse(row.state);
  const facts = { reworkCount: row.rework_count, reviewOnFile: row.review_on_file };
  if (state === "needs_human") {
    return {
      state,
      heldFrom: ActiveState.parse(row.held_from),
      holdReason: HoldReason.parse(row.hold_reason),
      ...facts,
    };
  }
  return { state, ...facts };
}

/** Marks this transaction as the state writer so the trigger lets the write through. */
async function allowStateWrite(tx: Queryable): Promise<void> {
  await tx.query("SELECT set_config('studio.state_writer', 'state-machine', true)");
}

/**
 * Events that claim a review exists: recording one, passing one, and the
 * operator approving through the review gate.
 */
function reliesOnAReview(event: VideoEvent): boolean {
  return (
    event.type === "review_recorded" ||
    event.type === "review_passed" ||
    (event.type === "human_released" && event.to === "reviewed")
  );
}

/** A blank key would be stored as a real value and collide with itself on the next retry. */
export function assertIdempotencyKey(key: string | undefined): void {
  if (key !== undefined && key.trim() === "") {
    throw new Error("an idempotency key cannot be blank; leave it out or give it a value");
  }
}

export async function getVideoPosition(db: Queryable, videoId: VideoId): Promise<VideoPosition> {
  const { rows } = await db.query<PositionRow>(
    `SELECT ${POSITION_COLUMNS} FROM videos WHERE id = $1`,
    [videoId],
  );
  if (!rows[0]) throw new VideoNotFoundError(videoId);
  return toPosition(rows[0]);
}

export async function applyVideoEvent(
  db: Db,
  videoId: VideoId,
  event: VideoEvent,
  options: ApplyOptions,
): Promise<ApplyResult> {
  assertIdempotencyKey(options.idempotencyKey);
  return db.transaction(async (tx) => {
    // The row lock makes two concurrent events on one video run one after the other.
    const { rows } = await tx.query<PositionRow>(
      `SELECT ${POSITION_COLUMNS} FROM videos WHERE id = $1 FOR UPDATE`,
      [videoId],
    );
    if (!rows[0]) throw new VideoNotFoundError(videoId);
    const current = toPosition(rows[0]);

    if (options.idempotencyKey !== undefined) {
      const seen = await tx.query(
        "SELECT 1 FROM video_events WHERE video_id = $1 AND idempotency_key = $2",
        [videoId, options.idempotencyKey],
      );
      if (seen.rows.length > 0) return { position: current, applied: false };
    }

    const result = transition(current, event);
    if (!result.ok) throw new IllegalTransitionError(videoId, result.error);

    // The state machine trusts `reviewOnFile`. This is where that fact is
    // checked against what is really stored, so no caller can simply claim a
    // review happened, and a package swapped after its review does not count.
    if (reliesOnAReview(event) && !(await hasReviewOfCurrentPackage(tx, videoId))) {
      throw new IllegalTransitionError(
        videoId,
        `cannot apply ${event.type}: no review is stored for the video's current package`,
      );
    }

    const next = result.next;
    const held = next.state === "needs_human" ? next : undefined;
    // The detail is kept on the row only while it explains where the video sits.
    const detail = held || next.state === "failed" ? (options.detail ?? null) : null;

    await allowStateWrite(tx);
    await tx.query(
      `UPDATE videos
          SET state = $2, held_from = $3, hold_reason = $4, rework_count = $5,
              review_on_file = $6, state_detail = $7,
              updated_at = coalesce($8::timestamptz, now())
        WHERE id = $1`,
      [
        videoId,
        next.state,
        held?.heldFrom ?? null,
        held?.holdReason ?? null,
        next.reworkCount,
        next.reviewOnFile,
        detail,
        options.at ?? null,
      ],
    );
    await tx.query(
      `INSERT INTO video_events (video_id, event, from_state, to_state, actor, detail, idempotency_key, at)
       VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7, coalesce($8::timestamptz, now()))`,
      [
        videoId,
        JSON.stringify(event),
        current.state,
        next.state,
        options.actor,
        options.detail ?? null,
        options.idempotencyKey ?? null,
        options.at ?? null,
      ],
    );
    return { position: next, applied: true };
  });
}

export interface NewVideo {
  brandId: BrandId;
  /** The scout item this idea came from. One candidate makes at most one video. */
  candidateId?: CandidateId;
  styleId?: StyleId;
  topic: string;
  angle?: string;
  topicEmbedding?: readonly number[];
  sensitive?: boolean;
  priority?: number;
  freshnessDeadline?: Date;
}

/**
 * Creates a video in `candidate`. Calling it again for the same candidate
 * returns the video that already exists.
 */
export async function createVideo(
  db: Db,
  video: NewVideo,
  options: Pick<ApplyOptions, "actor" | "at">,
): Promise<{ videoId: VideoId; created: boolean }> {
  return db.transaction(async (tx) => {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO videos (brand_id, candidate_id, style_id, topic, angle, topic_embedding,
                           sensitive, priority, freshness_deadline, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::vector, $7, $8, $9::timestamptz,
               coalesce($10::timestamptz, now()), coalesce($10::timestamptz, now()))
       ON CONFLICT (candidate_id) DO NOTHING
       RETURNING id`,
      [
        video.brandId,
        video.candidateId ?? null,
        video.styleId ?? null,
        video.topic,
        video.angle ?? null,
        video.topicEmbedding ? toVector(video.topicEmbedding) : null,
        video.sensitive ?? false,
        video.priority ?? 0,
        video.freshnessDeadline ?? null,
        options.at ?? null,
      ],
    );
    if (!inserted.rows[0]) {
      const existing = await tx.query<{ id: string }>(
        "SELECT id FROM videos WHERE candidate_id = $1",
        [video.candidateId],
      );
      return { videoId: VideoId.parse(existing.rows[0]?.id), created: false };
    }
    const videoId = VideoId.parse(inserted.rows[0].id);
    await tx.query(
      `INSERT INTO video_events (video_id, event, from_state, to_state, actor, at)
       VALUES ($1, '{"type":"created"}'::jsonb, NULL, 'candidate', $2, coalesce($3::timestamptz, now()))`,
      [videoId, options.actor, options.at ?? null],
    );
    return { videoId, created: true };
  });
}
