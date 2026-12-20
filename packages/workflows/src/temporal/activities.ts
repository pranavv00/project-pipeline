import { Context, heartbeat } from "@temporalio/activity";
import type { BrandId } from "@studio/core";
import { finishResearchRun, getBrand, startResearchRun } from "@studio/db";
import { brandDay, createResearchActivities } from "../research/activities";
import type { ResearchInput, ResearchResult } from "../research/types";
import type { Runtime } from "../runtime";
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
