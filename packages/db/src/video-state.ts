import {
  redact,
  ActiveState,
  HoldReason,
  VideoId,
  VideoState,
  transition,
  type BrandId,
  type PublishMode,
  type CandidateId,
  type StyleId,
  type VideoEvent,
  type VideoPosition,
} from "@studio/core";
import { toVector, type Db, type Queryable } from "./client";
import { hasReviewOfCurrentPackage, latestPackageId, publishingMode } from "./reviews";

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
  /** Explicit live requests require live evidence, even outside a live worker. */
  mode?: PublishMode;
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
  cleared_package_id: string | null;
}

const POSITION_COLUMNS =
  "state, held_from, hold_reason, rework_count, review_on_file, cleared_package_id";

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
 * Checks an event against what is really stored, beyond what the state
 * machine can know. The machine trusts `reviewOnFile`; this is where that
 * fact, and the package it belongs to, are verified, so no caller can simply
 * claim a review happened and a package swapped after clearance does not count.
 * Returns why the event must be refused, or undefined.
 */
async function storedEvidenceProblem(
  tx: Queryable,
  videoId: VideoId,
  event: VideoEvent,
  mode: PublishMode,
  clearedPackageId: string | null,
): Promise<string | undefined> {
  if (
    event.type === "slot_assigned" ||
    event.type === "publish_confirmed" ||
    (event.type === "human_released" && event.to === "scheduled")
  ) {
    if (!clearedPackageId || clearedPackageId !== (await latestPackageId(tx, videoId)))
      return "the package was replaced after it was cleared, so it needs a new review";
    const live =
      mode === "live" ||
      (
        await tx.query("SELECT 1 FROM publications WHERE video_id=$1 AND mode='live' LIMIT 1", [
          videoId,
        ])
      ).rowCount > 0;
    if (
      !(await hasReviewOfCurrentPackage(tx, videoId, {
        passing: true,
        mode: live ? "live" : "dry_run",
      }))
    )
      return "the latest review must pass for the current package and renders";
  }
  switch (event.type) {
    case "review_recorded":
      return (await hasReviewOfCurrentPackage(tx, videoId))
        ? undefined
        : "no review is stored for the video's current package";
    case "human_released":
      if (event.to !== "reviewed") return undefined;
      return (await hasReviewOfCurrentPackage(tx, videoId, { passing: true, mode }))
        ? undefined
        : "no review qualifies for approval. A passing independent review of the current package is required";
    case "review_passed":
      return (await hasReviewOfCurrentPackage(tx, videoId, { passing: true, mode }))
        ? undefined
        : "no passing review is stored for the video's current package";
    default:
      return undefined;
  }
}

/**
 * Which package is cleared for publishing after this move. Passing the review
 * gate clears the newest package. Going back to be remade or re-reviewed
 * clears nothing. Any other move leaves it as it was.
 */
async function clearedPackageAfter(
  tx: Queryable,
  videoId: VideoId,
  current: VideoPosition,
  next: VideoPosition,
  clearedPackageId: string | null,
): Promise<string | null> {
  const where = next.state === "needs_human" ? next.heldFrom : next.state;
  if (!next.reviewOnFile || where === "packaged") return null;
  const passedTheGate = next.state === "reviewed" && current.state !== "scheduled";
  const cameFromPackaged =
    current.state === "packaged" ||
    (current.state === "needs_human" && current.heldFrom === "packaged");
  if (passedTheGate && cameFromPackaged) return (await latestPackageId(tx, videoId)) ?? null;
  return clearedPackageId;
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

    if (
      current.state === "needs_human" &&
      current.holdReason === "reviewer_unsure" &&
      event.type === "human_released" &&
      event.to === "reviewed"
    )
      throw new IllegalTransitionError(videoId, "A confident review is required");
    const result = transition(current, event);
    if (!result.ok) throw new IllegalTransitionError(videoId, result.error);

    const mode = publishingMode() === "live" ? "live" : (options.mode ?? "dry_run");
    const problem = await storedEvidenceProblem(
      tx,
      videoId,
      event,
      mode,
      rows[0].cleared_package_id,
    );
    if (problem) {
      throw new IllegalTransitionError(videoId, `cannot apply ${event.type}: ${problem}`);
    }

    const next = result.next;
    let detailText = options.detail;
    if (
      current.state === "reviewed" &&
      event.type === "escalated" &&
      options.actor === "publisher" &&
      mode === "live" &&
      !(await hasReviewOfCurrentPackage(tx, videoId, { passing: true, mode }))
    ) {
      detailText =
        "Live publishing requires a passing live review. Release to packaged and run review again.";
    }
    const cleared = await clearedPackageAfter(
      tx,
      videoId,
      current,
      next,
      rows[0].cleared_package_id,
    );
    const held = next.state === "needs_human" ? next : undefined;
    // The detail is kept on the row only while it explains where the video sits.
    const detail = held || next.state === "failed" ? (redact(detailText) ?? null) : null;

    await allowStateWrite(tx);
    await tx.query(
      `UPDATE videos
          SET state = $2, held_from = $3, hold_reason = $4, rework_count = $5,
              review_on_file = $6, state_detail = $7,
              updated_at = coalesce($8::timestamptz, now()), cleared_package_id = $9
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
        cleared,
      ],
    );
    await tx.query(
      `INSERT INTO video_events (video_id, event, from_state, to_state, actor, detail, idempotency_key, at)
       VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7, coalesce($8::timestamptz, now()))`,
      [
        videoId,
        JSON.stringify(redact(event)),
        current.state,
        next.state,
        options.actor,
        redact(detailText) ?? null,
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
