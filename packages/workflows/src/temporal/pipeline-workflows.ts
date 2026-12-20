import { proxyActivities, sleep } from "@temporalio/workflow";
import type { VideoId } from "@studio/core";
import { videoPipeline } from "../pipeline/orchestration";
import type { TemporalActivities } from "./activities";

// https://typescript.temporal.io/api/namespaces/workflow#proxyactivities
const acts = proxyActivities<TemporalActivities>({
  startToCloseTimeout: "60m",
  retry: { maximumAttempts: 3, initialInterval: 500 },
});

/** Join the dispatcher's delivery workflow. Only that workflow drives publisher activities. */
export function pipelineWorkflow(id: VideoId) {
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

/** Run one learning tick per brand independently of the per-video timers. */
export async function learningWorkflow() {
  const ids = await acts.learningBrands();
  return Promise.all(ids.map((id) => acts.learnScheduledBrand(id)));
}
