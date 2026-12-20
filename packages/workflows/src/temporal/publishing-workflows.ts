import { condition, defineSignal, proxyActivities, setHandler, sleep } from "@temporalio/workflow";
import type { VideoId } from "@studio/core";
import { publishVideo, checkAccountHealth } from "../publishing/orchestration";
import type { TemporalActivities } from "./activities";

// https://typescript.temporal.io/api/namespaces/workflow#sleep
const activities = proxyActivities<TemporalActivities>({
  startToCloseTimeout: "25m",
  retry: { maximumAttempts: 3, initialInterval: 500 },
});
const resume = defineSignal("resumePublishing");

/** Sleep until the next delivery action. A human hold waits for an explicit state change. */
export async function publishingWorkflow(id: VideoId) {
  let resumed = false;
  setHandler(resume, () => {
    resumed = true;
  });
  for (;;) {
    resumed = false;
    const result = await publishVideo(activities, id, async (_at, delay, interruptible) => {
      // https://typescript.temporal.io/api/namespaces/workflow#condition
      if (interruptible) {
        await activities.publishingWait(id, "dispatch");
        const interrupted = await condition(() => resumed, delay);
        await activities.publishingWait(id, null);
        return !interrupted;
      }
      await sleep(delay);
      return true;
    });
    if (["published", "measured", "failed"].includes(result.state)) return result;
    if (resumed) continue;
    // No activity retry while paused or awaiting operator action. The dispatcher
    // also wakes a quota move only when the next slot enters its freshness window.
    await activities.publishingWait(id, result.state === "scheduled" ? "dispatch" : "operator");
    await condition(() => resumed);
    await activities.publishingWait(id, null);
  }
}

/** Poll each connected account independently every six hours. */
export function accountHealthWorkflow() {
  return checkAccountHealth(activities);
}

/** Pick up reviewed arrivals and operator releases on the worker queue. */
export function dispatchPublishingWorkflow() {
  return activities.dispatchPublishing();
}
