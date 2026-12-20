import type { BrandId, VideoId } from "@studio/core";
import type { ResearchInput } from "../research/types";

export const STUDIO_QUEUE = "studio";

// Join an open run and refuse every closed run (even failed ones) during retention.
// The research_runs result also protects completed days beyond retention.
// https://docs.temporal.io/workflow-execution/workflowid-runid
export const START_ONCE = {
  workflowIdConflictPolicy: "USE_EXISTING",
  workflowIdReusePolicy: "REJECT_DUPLICATE",
} as const;

/** Key manual and scheduled research by the same brand-local date. */
export function researchWorkflowId({ brandId, day }: ResearchInput): string {
  return `research:${brandId}:${day}`;
}

/** Keep all production attempts and review rounds under one video ID. */
export function productionWorkflowId(videoId: VideoId): string {
  return `production:${videoId}`;
}

/** Give each brand a stable schedule independent of its daily execution IDs. */
export function researchScheduleId(brandId: BrandId): string {
  return `daily-research:${brandId}`;
}

/** A video keeps one publishing execution across both platforms and all its slots. */
export function publishingWorkflowId(id: VideoId) {
  return "publishing:" + id;
}
export const HEALTH_SCHEDULE_ID = "studio-account-health";
export const DISPATCH_SCHEDULE_ID = "studio-publishing";
export const LEARNING_SCHEDULE_ID = "studio-learning";
