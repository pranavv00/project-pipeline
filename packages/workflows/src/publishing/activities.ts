import type { AccountId, VideoId } from "@studio/core";
import {
  applyVideoEvent,
  getAccount,
  getVideo,
  IllegalTransitionError,
  listPublications,
  publisherHeartbeat,
  publishingPaused,
  queueTransaction,
} from "@studio/db";
import type { Runtime } from "../runtime";
import type { PublishingActivities, PublishingResult } from "./types";

export type PublishingRuntime = Pick<Runtime, "clock" | "db" | "publisher">;

const permanent = new Set([
  "Current review required",
  "Account mode mismatch",
  "Publication mode mismatch",
  "Reconciliation reference missing from reviewed text",
  "No free slot with quota in the next year",
]);

/** Turn database dates into JSON and keep the publisher's durable holds visible. */
export function createPublishingActivities({
  db,
  clock,
  publisher,
}: PublishingRuntime): PublishingActivities {
  async function snapshot(id: VideoId, problem?: string): Promise<PublishingResult> {
    const rows = await listPublications(db, id);
    let video = await getVideo(db, id);
    if (!video) throw new Error("Unknown video");
    const failed =
      rows.length > 0 &&
      rows.every(
        (p) => ["held", "failed", "cancelled"].includes(p.status) && p.status_reason !== "paused",
      );
    if (problem || (video.state === "scheduled" && failed)) {
      const detail =
        problem ?? rows.map((p) => p.platform + " " + (p.status_reason ?? p.status)).join(", ");
      await queueTransaction(db, async (tx) => {
        const current = await getVideo(tx, id);
        if (current?.state === "reviewed" || current?.state === "scheduled")
          await applyVideoEvent(
            tx,
            id,
            { type: "escalated", reason: "stage_failed" },
            { actor: "publisher", at: clock.now(), detail },
          );
      });
      video = (await getVideo(db, id))!;
    }
    return {
      videoId: id,
      state: video.state,
      detail: video.stateDetail,
      now: +clock.now(),
      paused: await publishingPaused(db),
      destinations: rows.map((p) => ({
        platform: p.platform,
        status: p.status,
        reason: p.status_reason,
        slot: +p.slot_at,
        check: p.check_at ? +p.check_at : null,
        updated: +p.updated_at,
        slotReason: p.slot_reason,
      })),
    };
  }
  return {
    async scheduleVideo(id) {
      await publisherHeartbeat(db, publisher.mode, clock.now());
      const video = await getVideo(db, id);
      try {
        if (video?.state === "reviewed") await publisher.schedule(id);
        if (video?.state === "scheduled") {
          const rows = await listPublications(db, id);
          if (rows.length !== 2 || rows.some((p) => p.mode !== publisher.mode))
            return snapshot(id, "Missing publication or publication mode mismatch");
        }
      } catch (e) {
        if (e instanceof IllegalTransitionError || (e instanceof Error && permanent.has(e.message)))
          return snapshot(id, e.message);
        throw e;
      }
      return snapshot(id);
    },
    async advancePublication(id, platform) {
      await publisherHeartbeat(db, publisher.mode, clock.now());
      try {
        const outcome = await publisher.tickOne(id + ":" + platform);
        if (outcome === "refused") {
          // A mode change during a timer must not spin on a permanently due key.
          const row = (await listPublications(db, id)).find((p) => p.platform === platform);
          if (
            !row ||
            row.mode !== publisher.mode ||
            (await getAccount(db, row.account_id)).mode !== publisher.mode
          )
            return snapshot(id, "Missing publication or account mode mismatch");
        }
      } catch (e) {
        // A package swap after remote acceptance invalidates publish_confirmed.
        if (e instanceof IllegalTransitionError) return snapshot(id, e.message);
        throw e;
      }
      return snapshot(id);
    },
    async healthAccounts() {
      return (
        await db.query<{ id: AccountId }>(
          "SELECT id FROM accounts WHERE mode=$1 AND status <> 'disconnected' ORDER BY id",
          [publisher.mode],
        )
      ).rows.map((a) => a.id);
    },
    async checkAccount(id) {
      const { reason } = await publisher.checkHealth(id);
      return { reason };
    },
  };
}
