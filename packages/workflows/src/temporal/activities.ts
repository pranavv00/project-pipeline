import { dailyActivities } from "../daily/activities";
import { startPipeline } from "./pipeline-client";
import { claimReleases } from "../daily/releases";
import { Context, heartbeat } from "@temporalio/activity";
import type { BrandId, VideoId } from "@studio/core";
import { finishResearchRun, getBrand, listBrands, startResearchRun } from "@studio/db";
import { brandDay, createResearchActivities } from "../research/activities";
import type { ResearchInput, ResearchResult } from "../research/types";
import type { Runtime } from "../runtime";
import { createPublishingActivities } from "../publishing/activities";
import { dispatchPublishing } from "./publishing-dispatch";
import { pipelineActivities } from "../pipeline/activities";
import { runLearning } from "../learning/activities";
import { startPublishing } from "./publishing-client";
import { startResearch } from "./client";

// Detect worker loss during long requests. The start-to-close limit still bounds
// a hung upstream even while this process is healthy.
// https://typescript.temporal.io/api/interfaces/common.ActivityOptions
async function withHeartbeat<T>(work: () => Promise<T>): Promise<T> {
  heartbeat();
  const timer = setInterval(() => heartbeat(), 15_000);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}

/** Bind I/O to the worker process, keeping only JSON in workflow history. */
export function temporalActivities(rt: Runtime) {
  const stages = createResearchActivities(rt);
  return {
    ...stages,
    ...dailyActivities(rt),
    async launchVideo(id: VideoId) {
      await startPipeline(Context.current().client, id, rt.db);
    },
    claimReleases: () => claimReleases(rt),
    ...pipelineActivities(rt),
    async requestDelivery(id: VideoId) {
      await startPublishing(Context.current().client, id);
    },
    async learningBrands() {
      return (await listBrands(rt.db)).map((brand) => brand.id);
    },
    learnScheduledBrand: (id: BrandId) => withHeartbeat(() => runLearning(rt, rt.publisher, id)),
    ...createPublishingActivities(rt),
    async publishingWait(id: VideoId, reason: "operator" | "dispatch" | null) {
      if (reason === null)
        await rt.db.query("DELETE FROM publishing_waits WHERE video_id=$1", [id]);
      else
        await rt.db.query(
          `INSERT INTO publishing_waits(video_id,mode,waiting_for) VALUES($1,$2,$3)
        ON CONFLICT(video_id) DO UPDATE SET waiting_for=excluded.waiting_for,mode=excluded.mode`,
          [id, rt.config.publishMode, reason],
        );
    },
    dispatchPublishing: () => dispatchPublishing(Context.current().client, rt),
    scout: (input: ResearchInput) => withHeartbeat(() => stages.scout(input)),
    writeBrief: (input: Parameters<typeof stages.writeBrief>[0]) =>
      withHeartbeat(() => stages.writeBrief(input)),
    decideTopics: (input: Parameters<typeof stages.decideTopics>[0]) =>
      withHeartbeat(() => stages.decideTopics(input)),

    async beginResearch(input: ResearchInput) {
      const { run } = await startResearchRun(rt.db, input.brandId, input.day, rt.clock.now());
      return run.status === "done" ? (run.result as ResearchResult) : null;
    },

    async completeResearch(input: ResearchInput, result: ResearchResult) {
      await finishResearchRun(rt.db, input.brandId, input.day, result, rt.clock.now());
    },

    async dispatchResearch(brandId: BrandId, scheduledAt: string) {
      const brand = await getBrand(rt.db, brandId);
      if (!brand || brand.paused) return;
      await startResearch(Context.current().client, brand, brandDay(new Date(scheduledAt), brand));
    },
  };
}

export type TemporalActivities = ReturnType<typeof temporalActivities>;
