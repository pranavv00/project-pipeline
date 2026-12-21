import type { Client } from "@temporalio/client";
import type { PublishMode, VideoId, VideoState } from "@studio/core";
import { publisherHeartbeat, publishingPaused, type Account, type Publication } from "@studio/db";
import { GATE, resumable } from "@studio/publisher/policy";
import type { Runtime } from "../runtime";
import { startPublishing } from "./publishing-client";

type Candidate = Pick<
  Publication,
  "status" | "status_reason" | "updated_at" | "project" | "platform_post_id" | "mode" | "slot_at"
> & {
  id: VideoId;
  state: VideoState;
  waiting_for: string | null;
  wait_mode: PublishMode | null;
  account_mode: PublishMode;
  account_status: Account["status"];
};

/** Join open deliveries and restart abandoned or newly eligible work in this mode. */
export async function dispatchPublishing(client: Client, rt: Runtime) {
  const { db, clock, config } = rt;
  const at = clock.now();
  const mode = config.publishMode;
  await publisherHeartbeat(db, mode, at);
  const paused = await publishingPaused(db);
  const { rows } = await db.query<Candidate>(
    `SELECT v.id,v.state,w.waiting_for,w.mode AS wait_mode,
      p.status,p.status_reason,p.updated_at,p.project,p.platform_post_id,p.mode,p.slot_at,
      a.mode AS account_mode,a.status AS account_status
    FROM videos v LEFT JOIN publishing_waits w ON w.video_id=v.id
    LEFT JOIN publications p ON p.video_id=v.id AND p.mode=$1
    LEFT JOIN accounts a ON a.id=p.account_id
    WHERE v.state='reviewed' OR (v.state='failed' AND w.mode=$1)
      OR (v.state='scheduled' AND NOT EXISTS (
        SELECT 1 FROM publications other WHERE other.video_id=v.id AND other.mode<>$1))
      OR (v.state IN ('published','measured') AND (w.mode=$1 OR p.status IN ('scheduled','publishing','published','held')))
      OR (v.state='needs_human' AND v.held_from='scheduled' AND v.hold_reason='stage_failed' AND p.status='held')
    ORDER BY v.priority DESC,v.created_at,v.id`,
    [mode],
  );
  function shouldStart(row: Candidate) {
    const waiting = row.wait_mode !== null;
    const subscribed = row.wait_mode === mode;
    if (row.state === "reviewed") return !waiting || subscribed;
    if (row.state === "failed") return subscribed;
    const settled = row.state === "published" || row.state === "measured";
    // Close an existing subscription even when a peer finished the video.
    if (settled && subscribed) return true;
    if (row.state === "scheduled" && subscribed && row.waiting_for === "operator") return true;
    if (row.status === "held") {
      return resumable(
        row,
        { status: row.account_status, mode: row.account_mode },
        { mode, paused, project: rt.publishing.project, now: +at },
      );
    }
    const active = row.status === "publishing" || row.status === "published";
    if (settled) return row.account_mode === mode && (active || row.status === "scheduled");
    if (row.state !== "scheduled") return false;
    if (!waiting) return true;
    return subscribed && (active || (row.status === "scheduled" && +row.slot_at <= +at + GATE));
  }

  const started = new Set<VideoId>();
  for (const row of rows) {
    if (started.has(row.id)) continue;
    if (!shouldStart(row)) continue;
    started.add(row.id);
    const handle = await startPublishing(client, row.id, true);
    if (row.wait_mode !== null) await handle.signal("resumePublishing");
  }
}
