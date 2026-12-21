import { proxyActivities, sleep, workflowInfo } from "@temporalio/workflow";
import type { VideoId } from "@studio/core";
import { videoPipeline, type PipelineResult } from "../pipeline/orchestration";
import type { TemporalActivities } from "./activities";

// https://typescript.temporal.io/api/namespaces/workflow#proxyactivities
const acts = proxyActivities<TemporalActivities>({
  startToCloseTimeout: "60m",
  retry: { maximumAttempts: 3, initialInterval: 500 },
});

const durable = proxyActivities<TemporalActivities>({
  startToCloseTimeout: "1m",
  retry: { maximumAttempts: 0 },
});

/** Join the dispatcher's delivery workflow and report exhausted video attempts. */
export async function pipelineWorkflow(id: VideoId): Promise<PipelineResult> {
  try {
    const result = await runStages(id);
    if (result.stoppedAt && result.state !== "candidate") {
      await durable.alertVideo(id, result.reason ?? "Pipeline stopped");
    }
    return result;
  } catch {
    const reason = "Video pipeline failed after retries";
    await durable.stopVideo(id, reason, workflowInfo().runId);
    const { state } = await durable.pipelinePosition(id);
    return { videoId: id, state, reason };
  }
}

function runStages(id: VideoId) {
  return videoPipeline(
    acts,
    id,
    async (videoId) => {
      await acts.requestDelivery(videoId);
      // Observe holds too. Waiting for the publishing result alone would hang
      // through a human hold because that workflow stays open for the operator.
      let delay = 1000;
      for (;;) {
        const position = await acts.pipelinePosition(videoId);
        if (position.state !== "reviewed" && position.state !== "scheduled") return position;
        await sleep(delay);
        delay = Math.min(delay * 2, 600000);
      }
    },
    async (_at, delay) => {
      await sleep(delay);
      return true;
    },
  );
}
