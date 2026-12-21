import { redact, type VideoId } from "@studio/core";
import {
  applyVideoEvent,
  getBrand,
  getResearchRun,
  getVideo,
  listVideos,
  queueTransaction,
  raiseAlert,
  type Db,
} from "@studio/db";
import type { Runtime } from "../runtime";
import type { ResearchInput } from "../research/types";

function safeDetail(detail: string) {
  return String(redact(detail)).slice(0, 1500);
}

/** Store the day's reservations and turn exhausted retries into actionable holds. */
export function dailyActivities({ db, clock }: Runtime) {
  async function registerSlate(
    { brandId, day }: ResearchInput,
    capacity: number,
    selected: VideoId[],
    held: VideoId[],
  ) {
    await db.query(
      `INSERT INTO daily_videos(video_id, brand_id, day, capacity, claimed)
      SELECT id,$1,$2,$3,id=ANY($4::uuid[]) FROM videos
      WHERE brand_id=$1 AND id=ANY($5::uuid[]) ON CONFLICT DO NOTHING`,
      [brandId, day, capacity, selected, [...selected, ...held]],
    );
  }

  async function report(tx: Db, id: VideoId, detail: string) {
    const video = await getVideo(tx, id);
    if (
      !video ||
      video.holdReason === "awaiting_approval" ||
      video.holdReason === "sensitive_topic"
    )
      return;
    await raiseAlert(tx, {
      brandId: video.brandId,
      videoId: id,
      kind: "daily_failed",
      level: "warning",
      message: safeDetail(detail),
      at: clock.now(),
      dedupeKey: "daily_failed:" + id,
    });
  }

  async function hold(tx: Db, id: VideoId, detail: string, key: string, budget = false) {
    await applyVideoEvent(
      tx,
      id,
      { type: "escalated", reason: budget ? "budget_exceeded" : "stage_failed" },
      {
        actor: "system",
        at: clock.now(),
        detail: safeDetail(detail),
        idempotencyKey: "daily:" + key,
      },
    );
  }

  return {
    async dailyCapacity({ brandId }: ResearchInput) {
      const brand = await getBrand(db, brandId);
      return brand && !brand.paused ? brand.profile.dailyVideos : 0;
    },
    registerSlate,
    async stopVideo(id: VideoId, detail: string, key: string) {
      await queueTransaction(db, async (tx) => {
        await tx.query("SELECT id FROM videos WHERE id=$1 FOR UPDATE", [id]);
        const video = await getVideo(tx, id);
        if (video && !["failed", "needs_human", "measured", "published"].includes(video.state)) {
          await hold(tx, id, detail, key);
        }
        await report(tx, id, detail);
      });
    },
    alertVideo: (id: VideoId, detail: string) => report(db, id, detail),
    async stopDay(input: ResearchInput, ids: VideoId[], detail: string, budget: boolean) {
      const { brandId, day } = input;
      const run = await getResearchRun(db, brandId, day);
      // A returned stop already has a research alert. Thrown failures need one too.
      if (!run?.result || !(run.result as { stopped?: unknown }).stopped) {
        await raiseAlert(db, {
          brandId,
          kind: "daily_failed",
          level: "warning",
          message: day + " — " + safeDetail(detail),
          at: clock.now(),
          dedupeKey: "daily_failed:" + brandId + ":" + day,
        });
      }
      if (!run) return;
      // Scout can commit rows before failing to return its shortlist.
      const slate =
        ids.length || run.status === "done"
          ? ids
          : (await listVideos(db, { brandId, states: ["candidate"] }))
              .filter((v) => v.candidateId)
              .map((v) => v.id);
      const brand = await getBrand(db, brandId);
      if (!brand) return;
      await registerSlate(input, brand.profile.dailyVideos, [], slate);
      await queueTransaction(db, async (tx) => {
        for (const id of slate) {
          const video = await getVideo(tx, id);
          if (video && ["candidate", "approved"].includes(video.state))
            await hold(tx, id, detail, day, budget);
        }
      });
    },
  };
}
