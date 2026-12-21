import { VideoId, VideoOrigin } from "@studio/core";
import type { Queryable } from "./client";
import { VideoNotFoundError } from "./video-state";

/** Mark a video as made from the operator's own clip. Intake calls it right after createVideo. */
export async function setVideoOrigin(
  db: Queryable,
  videoId: VideoId,
  origin: VideoOrigin,
): Promise<void> {
  const { rowCount } = await db.query("UPDATE videos SET origin=$2 WHERE id=$1", [
    videoId,
    VideoOrigin.parse(origin),
  ]);
  if (!rowCount) throw new VideoNotFoundError(videoId);
}

/** Where a video's picture and words come from. Throws VideoNotFoundError for an unknown video. */
export async function getVideoOrigin(db: Queryable, videoId: VideoId): Promise<VideoOrigin> {
  const { rows } = await db.query<{ origin: string }>("SELECT origin FROM videos WHERE id=$1", [
    videoId,
  ]);
  if (!rows[0]) throw new VideoNotFoundError(videoId);
  return VideoOrigin.parse(rows[0].origin);
}

/** The video an event with this idempotency key belongs to, if any. */
export async function findVideoByEventKey(
  db: Queryable,
  key: string,
): Promise<VideoId | undefined> {
  const { rows } = await db.query<{ video_id: string }>(
    "SELECT video_id FROM video_events WHERE idempotency_key=$1 LIMIT 1",
    [key],
  );
  return rows[0] ? VideoId.parse(rows[0].video_id) : undefined;
}
