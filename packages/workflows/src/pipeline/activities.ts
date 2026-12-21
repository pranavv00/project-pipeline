import { HOUR, type BrandId, type HoldReason, type VideoId, type VideoState } from "@studio/core";
import {
  applyVideoEvent,
  checkpointHours,
  getBrand,
  getVideo,
  getVideoOrigin,
  listPublications,
  type Checkpoint,
} from "@studio/db";
import { createFootageActivities, type FootageOptions } from "../footage/activities";
import { editFootage } from "../footage/orchestration";
import { createLearningActivities } from "../learning/activities";
import { learnBrand } from "../learning/orchestration";
import { withRetries } from "../local";
import { createProductionActivities, type ProductionOptions } from "../production/activities";
import { produceVideo } from "../production/orchestration";
import { createReviewActivities, type ReviewOptions } from "../review/activities";
import type { Runtime } from "../runtime";

export interface PipelineOptions {
  production?: ProductionOptions;
  footage?: FootageOptions;
  review?: ReviewOptions;
  brainRoot?: string;
}

/** Read durable boundaries so a retry can skip a stage whose reply was lost. */
export function pipelineActivities(rt: Runtime, options: PipelineOptions = {}) {
  const { db, clock } = rt;
  async function pipelinePosition(id: VideoId) {
    // Keep the routing state and review event ID in the same database snapshot.
    // https://www.postgresql.org/docs/current/sql-select.html
    const { rows } = await db.query<{
      state: VideoState;
      brandId: BrandId;
      eventId: number;
      from: VideoState;
      actor: string;
      reason: HoldReason | null;
      detail: string | null;
    }>(
      `SELECT v.state,v.brand_id AS "brandId",e.id AS "eventId",e.actor,
              coalesce(v.held_from,
                CASE WHEN e.from_state='needs_human' THEN
                  (SELECT from_state FROM video_events WHERE video_id=v.id AND id<e.id ORDER BY id DESC LIMIT 1)
                END,e.from_state,v.state) AS "from",
              v.hold_reason AS reason,coalesce(v.state_detail,(SELECT detail FROM delivery_holds WHERE video_id=v.id),e.detail) AS detail
         FROM videos v JOIN video_events e ON e.video_id=v.id
         WHERE v.id=$1 ORDER BY e.id DESC LIMIT 1`,
      [id],
    );
    if (!rows[0]) throw new Error("Unknown video " + id);
    return rows[0];
  }
  return {
    pipelinePosition,
    ...createReviewActivities(rt, options.review),
    async produceStage(videoId: VideoId) {
      const { state } = await pipelinePosition(videoId);
      if (!["approved", "scripted", "planned"].includes(state)) return;
      if ((await getVideoOrigin(db, videoId)) === "footage") {
        await editFootage(withRetries(createFootageActivities(rt, options.footage)), { videoId });
        return;
      }
      const { rows } = await db.query<{
        eventId: number;
        from: "approved" | "scripted" | "planned";
        detail: string;
      }>(
        `SELECT id AS "eventId",to_state AS "from",coalesce(detail,'') AS detail FROM video_events
         WHERE video_id=$1 AND event->>'type' IN ('review_sent_back','human_released')
         AND to_state IN ('approved','scripted','planned')
         AND id > (SELECT min(id) FROM video_events WHERE video_id=$1 AND to_state='approved')
         ORDER BY id DESC LIMIT 1`,
        [videoId],
      );
      const acts = createProductionActivities(rt, { ...options.production, repair: rows[0] });
      await produceVideo(withRetries(acts), { videoId });
    },
    async holdForEditor(id: VideoId, eventId: number, detail: string | null) {
      if ((await getVideoOrigin(db, id)) === "footage") {
        const video = await getVideo(db, id);
        const slug = (video && (await getBrand(db, video.brandId))?.slug) ?? "<slug>";
        await applyVideoEvent(
          db,
          id,
          { type: "escalated", reason: "operator_correction" },
          {
            actor: "editor_in_chief",
            at: clock.now(),
            idempotencyKey: "pipeline:editor:" + eventId,
            detail:
              "The reviewer found this clip does not fit the brand: " +
              (detail ?? "") +
              " Bring another clip with pnpm studio edit --brand " +
              slug +
              " --clip <file> --own, or reject this one with pnpm studio reject " +
              id +
              ' --reason "<reason>".',
          },
        );
        return;
      }
      await applyVideoEvent(
        db,
        id,
        { type: "escalated", reason: "stage_failed" },
        {
          actor: "editor_in_chief",
          at: clock.now(),
          idempotencyKey: "pipeline:editor:" + eventId,
          detail: "Editor must reconsider this topic. " + (detail ?? ""),
        },
      );
    },
    async nextMeasurement(id: VideoId) {
      const posts = (await listPublications(db, id)).filter(
        (p) => p.status === "confirmed" && p.mode === rt.config.publishMode && p.published_at,
      );
      const { rows } = await db.query<{ publication_id: string; checkpoint: Checkpoint }>(
        "SELECT publication_id,checkpoint FROM metrics WHERE publication_id IN (SELECT id FROM publications WHERE video_id=$1)",
        [id],
      );
      const now = +clock.now();
      // A late retry can only observe the current age. Never backfill old counters.
      const pending = posts
        .flatMap((p) => {
          const ages = (Object.keys(checkpointHours) as Checkpoint[]).map((checkpoint) => ({
            checkpoint,
            at: +p.published_at! + checkpointHours[checkpoint] * HOUR,
          }));
          const current = ages.findLast((a) => a.at <= now);
          return ages.filter(
            (a) =>
              (a.at > now || a === current) &&
              !rows.some((r) => r.publication_id === p.id && r.checkpoint === a.checkpoint),
          );
        })
        .sort((a, b) => a.at - b.at);
      return { now, next: pending[0] ?? null };
    },
    async measureStage(id: VideoId) {
      const { brandId } = await pipelinePosition(id);
      // Fast-forward only this video's counters. The scheduled tick owns brand-wide polling.
      const posts = await listPublications(db, id);
      const learning = createLearningActivities(rt, rt.publisher, options.brainRoot);
      const { captures } = await learnBrand(
        {
          ...learning,
          due: async (scope) =>
            (await learning.due(scope)).filter((c) => posts.some((p) => p.id === c.publicationId)),
        },
        { brandId, mode: rt.config.publishMode },
      );
      return captures.map((c) => c.status);
    },
  };
}
export type PipelineActivities = ReturnType<typeof pipelineActivities>;
