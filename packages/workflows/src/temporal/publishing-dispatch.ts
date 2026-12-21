import type { Client } from "@temporalio/client";
import { MINUTE, type VideoId } from "@studio/core";
import { publisherHeartbeat, publishingPaused } from "@studio/db";
import type { Runtime } from "../runtime";
import { startPublishing } from "./publishing-client";

/** Join open deliveries and restart abandoned or newly eligible work in this mode. */
export async function dispatchPublishing(client: Client, rt: Runtime) {
  const { db, clock, config } = rt;
  const at = clock.now();
  await publisherHeartbeat(db, config.publishMode, at);
  const { rows } = await db.query<{ id: VideoId; waiting: boolean }>(
    `
    SELECT v.id,w.video_id IS NOT NULL AS waiting
    FROM videos v LEFT JOIN publishing_waits w ON w.video_id=v.id
    WHERE (w.video_id IS NULL AND (v.state='reviewed' OR
      (v.state='scheduled' AND NOT EXISTS (SELECT 1 FROM publications p WHERE p.video_id=v.id AND p.mode<>$1))))
    OR ((v.state IN ('scheduled','published','measured') OR
        (v.state='needs_human' AND v.held_from='scheduled' AND v.hold_reason='stage_failed')) AND EXISTS (
      SELECT 1 FROM publications p JOIN accounts a ON a.id=p.account_id
      WHERE p.video_id=v.id AND p.mode=$1 AND a.mode=$1 AND (
        (v.state IN ('published','measured') AND p.status IN ('scheduled','publishing','published')) OR
        (p.status='held' AND (
          (p.status_reason='paused' AND NOT $2) OR
          (p.status_reason IN ('account','auth') AND a.status='active' AND NOT $2) OR
          (p.status_reason='unknown' AND p.updated_at <= $4)
        ))
      )
    ))
    OR (w.mode=$1 AND (
      v.state IN ('failed','reviewed','published','measured') OR
      (v.state='scheduled' AND (w.waiting_for='operator' OR EXISTS (
        SELECT 1 FROM publications p WHERE p.video_id=v.id AND p.mode=$1 AND (
          (p.status='scheduled' AND p.slot_at <= $3) OR
          p.status IN ('publishing','published')
        )
      )))
    )) ORDER BY v.priority DESC,v.created_at,v.id`,
    [
      config.publishMode,
      await publishingPaused(db),
      new Date(+at + 30 * MINUTE),
      new Date(+at - 15 * MINUTE),
    ],
  );
  for (const row of rows) {
    const handle = await startPublishing(client, row.id, true);
    if (row.waiting) await handle.signal("resumePublishing");
  }
}
