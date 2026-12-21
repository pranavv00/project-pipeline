import { launchVideos } from "../daily/orchestration";
import {
  condition,
  defineSignal,
  proxyActivities,
  setHandler,
  sleep,
  workflowInfo,
} from "@temporalio/workflow";
import type { VideoId } from "@studio/core";
import { publishVideo, checkAccountHealth } from "../publishing/orchestration";
import type { TemporalActivities } from "./activities";

// https://typescript.temporal.io/api/namespaces/workflow#sleep
const activities = proxyActivities<TemporalActivities>({
  startToCloseTimeout: "25m",
  retry: { maximumAttempts: 3, initialInterval: 500 },
});
const deliveryActivities = proxyActivities<TemporalActivities>({
  // A progressing upload can span several ten-minute requests.
  // https://typescript.temporal.io/api/interfaces/common.ActivityOptions
  startToCloseTimeout: "6h",
  retry: { maximumAttempts: 3, initialInterval: 500 },
});
// Keep retrying the durable wake-up subscription and escalation through a DB outage.
// https://typescript.temporal.io/api/interfaces/common.RetryPolicy#maximumattempts
const durable = proxyActivities<TemporalActivities>({
  startToCloseTimeout: "30s",
  retry: { maximumAttempts: 0 },
});
const resume = defineSignal("resumePublishing");

/** Sleep until the next delivery action. A human hold waits for an explicit state change. */
export async function publishingWorkflow(id: VideoId) {
  let resumed = false;
  setHandler(resume, () => {
    resumed = true;
  });
  // A terminated predecessor may have left a subscription behind.
  await durable.publishingWait(id, null);
  const delivery = {
    scheduleVideo: (video: VideoId) => activities.scheduleVideo(video),
    advancePublication: deliveryActivities.advancePublication.bind(deliveryActivities),
    alertPublishingFailure: (video: VideoId) => durable.alertPublishingFailure(video),
  };
  for (;;) {
    resumed = false;
    const result = await publishVideo(delivery, id, async (_at, delay, interruptible) => {
      // https://typescript.temporal.io/api/namespaces/workflow#condition
      if (interruptible) {
        await durable.publishingWait(id, "dispatch");
        const interrupted = await condition(() => resumed, delay);
        await durable.publishingWait(id, null);
        return !interrupted;
      }
      await sleep(delay);
      return true;
    });
    if (["published", "measured", "failed"].includes(result.state)) return result;
    if (resumed) continue;
    // No activity retry while paused or awaiting operator action. The dispatcher
    // also wakes a quota move only when the next slot enters its freshness window.
    await durable.publishingWait(id, result.state === "scheduled" ? "dispatch" : "operator");
    await condition(() => resumed);
    await durable.publishingWait(id, null);
  }
}

/** Poll each connected account independently every six hours. */
export function accountHealthWorkflow() {
  return checkAccountHealth(activities);
}

/** Pick up reviewed arrivals and operator releases on the worker queue. */
export async function dispatchPublishingWorkflow() {
  async function resumeVideos() {
    const released = await activities.claimReleases();
    await launchVideos(
      {
        launchVideo: activities.launchVideo,
        stopVideo: (id, detail) => durable.stopVideo(id, detail, workflowInfo().runId),
      },
      released,
    );
  }
  await Promise.all([activities.dispatchPublishing(), resumeVideos()]);
}
