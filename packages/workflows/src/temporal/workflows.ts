import { defineSearchAttributeKey } from "@temporalio/common";
import { proxyActivities, workflowInfo } from "@temporalio/workflow";
import { runDaily } from "../daily/orchestration";
import type { BrandId, VideoId } from "@studio/core";
import { researchBrandDay } from "../research/orchestration";
import type { ResearchInput, ResearchResult } from "../research/types";
import type { TemporalActivities } from "./activities";

// Match the local runner. Returned agent stops are successful activity completions.
// https://typescript.temporal.io/api/interfaces/common.RetryPolicy
const retry = { maximumAttempts: 3, initialInterval: 500, backoffCoefficient: 2 };
const records = proxyActivities<TemporalActivities>({ startToCloseTimeout: "30s", retry });
const scout = proxyActivities<TemporalActivities>({
  startToCloseTimeout: "10m",
  heartbeatTimeout: "1m",
  retry,
});
const agents = proxyActivities<TemporalActivities>({
  startToCloseTimeout: "15m",
  heartbeatTimeout: "1m",
  retry,
});
const admission = proxyActivities<TemporalActivities>({ startToCloseTimeout: "2m", retry });

const durable = proxyActivities<TemporalActivities>({
  startToCloseTimeout: "1m",
  retry: { maximumAttempts: 0 },
});

/** Extend the existing brand-day execution so every trigger joins the same handoff. */
export function researchWorkflow(input: ResearchInput): Promise<ResearchResult> {
  const shortlist: VideoId[] = [];
  return runDaily(
    {
      research: (day) => researchStage(day, shortlist),
      dailyCapacity: records.dailyCapacity,
      registerSlate: records.registerSlate,
      launchVideo: records.launchVideo,
      stopDay: durable.stopDay,
      stopVideo: (id, detail) => durable.stopVideo(id, detail, workflowInfo().runId),
    },
    input,
    shortlist,
  );
}

async function researchStage(input: ResearchInput, shortlist: VideoId[]): Promise<ResearchResult> {
  const previous = await records.beginResearch(input);
  if (previous) {
    shortlist.push(...previous.ideas.map((i) => i.videoId));
    return previous;
  }
  const result = await researchBrandDay(
    {
      async scout(day) {
        const result = await scout.scout(day);
        shortlist.push(...result.shortlist.map((i) => i.videoId));
        return result;
      },
      writeBrief: agents.writeBrief,
      decideTopics: agents.decideTopics,
      admitIdea: admission.admitIdea,
      dropIdea: records.dropIdea,
      alertResearchStopped: records.alertResearchStopped,
    },
    input,
  );
  await records.completeResearch(input, result);
  return result;
}

/** Resolve the nominal schedule time even if the worker picks it up after midnight. */
export async function scheduledResearch(brandId: BrandId): Promise<void> {
  const info = workflowInfo();
  const scheduled = info.typedSearchAttributes.get(
    defineSearchAttributeKey("TemporalScheduledStartTime", "DATETIME"),
  );
  await records.dispatchResearch(brandId, (scheduled ?? info.startTime).toISOString());
}
export * from "./publishing-workflows";
export * from "./pipeline-workflows";

const learning = proxyActivities<TemporalActivities>({ startToCloseTimeout: "60m", retry });
/** Run the hourly learning activity independently for every brand. */
export async function learningWorkflow() {
  const brands = await learning.learningBrands();
  const learnBrand = learning.learnScheduledBrand;
  return Promise.all(brands.map((id) => learnBrand(id)));
}
