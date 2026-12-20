import type { Client } from "@temporalio/client";
import { MINUTE, type VideoId } from "@studio/core";
import { publisherHeartbeat, publishingPaused } from "@studio/db";
import type { Runtime } from "../runtime";
import { startPublishing } from "./publishing-client";

/** Wake only work made eligible by a new review, switch release or a due quota reservation. */
export async function dispatchPublishing(client: Client, rt: Runtime) {
  const { db, clock, config } = rt;
  const at = clock.now();
  await publisherHeartbeat(db, config.publishMode, at);
  const { rows } = await db.query<{ id: VideoId; waiting: boolean }>(
    `
    SELECT v.id,w.video_id IS NOT NULL AS waiting
    FROM videos v LEFT JOIN publishing_waits w ON w.video_id=v.id
    WHERE (w.video_id IS NULL AND v.state='reviewed') OR (w.mode=$1 AND (
      v.state IN ('failed','reviewed','published','measured') OR
      (v.state='scheduled' AND (w.waiting_for='operator' OR EXISTS (
        SELECT 1 FROM publications p WHERE p.video_id=v.id AND p.mode=$1 AND (
          (p.status='held' AND p.status_reason='paused' AND NOT $2) OR
          (p.status='scheduled' AND p.slot_reason IN ('quota or rate limit','displaced by priority','operator') AND p.slot_at <= $3)
        )
      )))
    )) ORDER BY v.priority DESC,v.created_at,v.id`,
    [config.publishMode, await publishingPaused(db), new Date(+at + 30 * MINUTE)],
  );
  for (const row of rows) {
    const handle = await startPublishing(client, row.id);
    if (row.waiting) await handle.signal("resumePublishing");
  }
}
