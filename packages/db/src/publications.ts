import type { AccountId, ArtifactId, Platform, PublishMode, VideoId } from "@studio/core";
import type { Db, Queryable } from "./client";

export type PublicationHold =
  | "auth"
  | "quota"
  | "unknown"
  | "refused"
  | "processing"
  | "paused"
  | "preflight"
  | "review"
  | "stale"
  | "account"
  | "brand"
  | "state"
  | "unexplained"
  | "unconfirmed"
  | "lookup_failed"
  | "absent"
  | "unpublished";

export type SlotKind = "legacy" | "slot" | "priority" | "displaced" | "operator" | "quota";

export interface Publication {
  id: string;
  video_id: VideoId;
  account_id: AccountId;
  platform: Platform;
  mode: PublishMode;
  idempotency_key: string;
  slot_at: Date;
  weekday: number;
  slot_kind: SlotKind;
  slot_reason: string;
  style_version: string;
  package_id: ArtifactId;
  render_id: ArtifactId;
  cover_digest: string | null;
  private_id: string | null;
  cover_set: boolean;
  lookup_required: boolean;
  media_digest: string | null;
  preparing: boolean;
  container_id: string | null;
  project: string;
  status:
    | "scheduled"
    | "publishing"
    | "uploaded"
    | "published"
    | "confirmed"
    | "held"
    | "cancelled"
    | "failed";
  status_reason: PublicationHold | null;
  attempts: number;
  platform_post_id: string | null;
  published_at: Date | null;
  confirmed_at: Date | null;
  check_at: Date | null;
  updated_at: Date;
}

/** Share the queue transaction with applyVideoEvent, whose own transaction joins it. */
export function queueTransaction<T>(db: Db, fn: (tx: Db) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(727275)");
    return fn({
      ...tx,
      driver: db.driver,
      transaction: (work) => work(tx),
      close: () => Promise.resolve(),
    });
  });
}

/** Read one promise by its stable dispatch key. */
export async function publication(db: Queryable, key: string) {
  return (
    await db.query<Publication>(
      `SELECT *
       FROM publications
       WHERE idempotency_key = $1`,
      [key],
    )
  ).rows[0];
}

/** List the individual platform outcomes in chronological order. */
export async function listPublications(db: Queryable, video?: VideoId) {
  return (
    await db.query<Publication>(
      `SELECT *
       FROM publications
       WHERE $1::uuid IS NULL OR video_id = $1
       ORDER BY slot_at, id`,
      [video ?? null],
    )
  ).rows;
}

/** Only one worker can own a scheduled attempt at this slot. */
export async function claimPublication(db: Queryable, p: Publication, at: Date) {
  return (
    await db.query<Publication>(
      `UPDATE publications
       SET status = 'publishing', preparing=true, attempts = attempts + 1, updated_at = $3, status_reason = NULL
       WHERE id = $1 AND slot_at = $2 AND status = 'scheduled' AND attempts = $4
       RETURNING *`,
      [p.id, p.slot_at, at, p.attempts],
    )
  ).rows[0];
}
