import type { AccountId, VideoId } from "@studio/core";
import {
  applyVideoEvent,
  getAccount,
  getLatestArtifact,
  getVideo,
  IllegalTransitionError,
  listPublications,
  publisherHeartbeat,
  publishingPaused,
  queueTransaction,
  raiseAlert,
  type Publication,
} from "@studio/db";
import { DeliveryPackage, destinations } from "@studio/publisher/contracts";
import { resumable, wakeup } from "@studio/publisher/policy";
import type { Runtime } from "../runtime";
import type { PublishingActivities, PublishingResult } from "./types";

export type PublishingRuntime = Pick<Runtime, "clock" | "db" | "publisher">;

const permanent = new Set([
  "Media already reserved by another brand",
  "Current review required",
  "Account mode mismatch",
  "Publication mode mismatch",
  "Reconciliation reference missing from reviewed text",
  "No free slot with quota in the next year",
]);

/** Turn database dates into JSON and keep the publisher's durable holds visible. */
export function createPublishingActivities(rt: PublishingRuntime): PublishingActivities {
  const { db, clock } = rt;
  async function canResume(p: Publication, paused: boolean, now: number) {
    return (
      p.status === "held" &&
      resumable(p, await getAccount(db, p.account_id), {
        paused,
        now,
        mode: rt.publisher.mode,
        project: rt.publisher.project,
      })
    );
  }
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
    const paused = await publishingPaused(db);
    const now = +clock.now();
    return {
      videoId: id,
      state: video.state,
      detail: problem ?? video.stateDetail,
      ...(problem ? { blocked: true } : {}),
      now,
      paused,
      destinations: await Promise.all(
        rows.map(async (p) => ({
          canResume: await canResume(p, paused, now),
          platform: p.platform,
          status: p.status,
          reason: p.status_reason,
          slot: +p.slot_at,
          check: p.check_at ? +p.check_at : null,
          updated: +p.updated_at,
          slotReason: p.slot_kind,
        })),
      ),
    };
  }
  return {
    async alertPublishingFailure(id, problem) {
      await raiseAlert(db, {
        videoId: id,
        at: clock.now(),
        level: "critical",
        kind: "publishing_failed",
        payload: { stack: problem?.stack },
        message:
          problem?.detail ??
          "Publishing activity exhausted its retries. Check the worker and publication queue.",
        dedupeKey: "publishing_failed:" + id,
      });
    },
    async scheduleVideo(id) {
      const { publisher } = rt;
      await publisherHeartbeat(db, publisher.mode, clock.now());
      const video = await getVideo(db, id);
      if (!video) throw new Error("Unknown video");
      try {
        if (video.state === "reviewed") await publisher.schedule(id);
        const heldByPublisher =
          video.state === "needs_human" &&
          video.heldFrom === "scheduled" &&
          video.holdReason === "stage_failed" &&
          (
            await db.query(
              "SELECT actor FROM video_events WHERE video_id=$1 ORDER BY id DESC LIMIT 1",
              [id],
            )
          ).rows[0]?.actor === "publisher";
        if (heldByPublisher || ["scheduled", "published", "measured"].includes(video.state)) {
          const rows = await listPublications(db, id);
          const pkg = DeliveryPackage.safeParse(
            (await getLatestArtifact(db, id, "package"))?.content,
          );
          // An unreadable package expects both, so it can never pass as complete.
          const expected = pkg.success ? destinations(pkg.data).length : 2;
          if (
            (video.state === "scheduled" && rows.length !== expected) ||
            rows.some((p) => p.mode !== publisher.mode)
          )
            return snapshot(id, "Missing publication or publication mode mismatch");
          const restored = [];
          const paused = await publishingPaused(db);
          for (const p of rows) {
            if (!(await canResume(p, paused, +clock.now()))) continue;
            const wake = wakeup(p.status_reason);
            if (heldByPublisher && wake === "lookup") await publisher.tickOne(p.idempotency_key);
            if (wake === "reconnect") restored.push(p.idempotency_key);
          }
          // Reopen only a publisher's own all-destinations hold. An editorial
          // hold must survive reconnects and late platform receipts.
          if (
            heldByPublisher &&
            (restored.length ||
              (await listPublications(db, id)).some(
                (p) => p.status === "published" || (p.status === "scheduled" && p.private_id),
              ))
          )
            await applyVideoEvent(
              db,
              id,
              { type: "human_released", to: "scheduled" },
              { actor: "publisher", at: clock.now() },
            );
          for (const key of restored) await publisher.tickOne(key);
        }
      } catch (e) {
        if (e instanceof IllegalTransitionError || (e instanceof Error && permanent.has(e.message)))
          return snapshot(id, e.message);
        throw e;
      }
      return snapshot(id);
    },
    async advancePublication(id, platform) {
      const { publisher } = rt;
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
          [rt.publisher.mode],
        )
      ).rows.map((a) => a.id);
    },
    async checkAccount(id) {
      const { reason } = await rt.publisher.checkHealth(id);
      return { reason };
    },
  };
}
