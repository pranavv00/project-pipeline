import type { VideoId } from "@studio/core";
import { queueTransaction } from "@studio/db";
import type { Runtime } from "../runtime";

/** Both operator surfaces commit human_released. Retry the handoff until the pipeline advances. */
export function claimReleases({ db }: Runtime) {
  return queueTransaction(db, async (tx) => {
    const { rows } = await tx.query<{ id: VideoId; claimed: boolean }>(`
      SELECT v.id,d.claimed FROM daily_videos d
      JOIN videos v ON v.id=d.video_id JOIN brands b ON b.id=d.brand_id
      JOIN LATERAL (SELECT event,id FROM video_events WHERE video_id=v.id ORDER BY id DESC LIMIT 1) e ON true
      WHERE NOT b.paused AND v.state IN ('approved','scripted','planned','rendered','packaged','reviewed')
        AND e.event->>'type'='human_released' ORDER BY e.id`);
    const ids: VideoId[] = [];
    for (const row of rows) {
      if (!row.claimed) {
        const claim = await tx.query(
          `UPDATE daily_videos d SET claimed=true
           WHERE video_id=$1 AND capacity > (SELECT count(*) FROM daily_videos
             WHERE brand_id=d.brand_id AND day=d.day AND claimed)`,
          [row.id],
        );
        if (!claim.rowCount) continue;
      }
      ids.push(row.id);
    }
    return ids;
  });
}
