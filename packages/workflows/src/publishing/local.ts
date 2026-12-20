import type { VideoId } from "@studio/core";
import { withRetries, type RetryPolicy } from "../local";
import { createPublishingActivities, type PublishingRuntime } from "./activities";
import { publishVideo } from "./orchestration";
import type { WaitUntil } from "./types";

/** Run until settled or deferred, using a caller-supplied timer for virtual time. */
export function runPublishing(
  rt: PublishingRuntime,
  id: VideoId,
  wait: WaitUntil = async (_at, delay) => {
    await new Promise((resolve) => setTimeout(resolve, Math.min(delay, 2_147_483_647)));
    return true;
  },
  retry?: RetryPolicy,
) {
  return publishVideo(withRetries(createPublishingActivities(rt), retry), id, wait);
}
