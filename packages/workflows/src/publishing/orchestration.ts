import type { Platform, VideoId } from "@studio/core";
import type { Destination, PublishingActivities, WaitUntil } from "./types";

type Delivery = Pick<
  PublishingActivities,
  "scheduleVideo" | "advancePublication" | "alertPublishingFailure"
>;

const minute = 60_000;

// Use the acceptance receipt's check time even if acceptance came after the slot.
function nextStep(row: Destination, gated: number | undefined, paused: boolean) {
  if (row.status === "published") return row.check;
  if (row.status === "publishing") return row.updated + 30 * minute;
  if (row.status === "held" && row.reason === "paused" && !paused) return 0;
  if (row.status !== "scheduled") return null;
  if (row.check !== null) return row.check;
  return row.slot - (row.platform === "instagram" && gated === row.slot ? 5 : 30) * minute;
}

/** Drive each platform independently in due-time order, re-reading slots after every action. */
export async function publishVideo(acts: Delivery, videoId: VideoId, wait: WaitUntil) {
  try {
    return await drive(acts, videoId, wait);
  } catch (error) {
    await acts.alertPublishingFailure(videoId);
    throw error;
  }
}

async function drive(acts: Delivery, videoId: VideoId, wait: WaitUntil) {
  let result = await acts.scheduleVideo(videoId);
  const started = result.now;
  const gated = new Map<Platform, number>();
  const deferred = new Set<Platform>();
  // The dispatcher owns future lookup deadlines. Yield after a negative
  // lookup so local callers never wait forever for an absent upload.
  while (!result.blocked && ["scheduled", "published", "measured"].includes(result.state)) {
    const [next] = result.destinations
      .flatMap((row) => {
        const at =
          row.status === "held" && row.reason === "unknown" && started >= row.updated + 15 * minute
            ? row.updated + 15 * minute
            : nextStep(row, gated.get(row.platform), result.paused);
        return at === null || deferred.has(row.platform) ? [] : [{ row, at }];
      })
      .sort((a, b) => a.at - b.at);
    if (!next) break;
    const { row, at } = next;
    // A switch release or a displaced slot can become actionable before the peer's timer.
    const interruptible =
      deferred.size > 0 ||
      result.destinations.some((d) =>
        ["paused", "unknown", "auth", "account"].includes(d.reason ?? ""),
      );
    if (at > result.now && !(await wait(at, at - result.now, interruptible))) break;
    result = await acts.advancePublication(videoId, row.platform);
    const after = result.destinations.find((d) => d.platform === row.platform);
    if (!after) continue;
    // A quota move is a new reservation. Finish the peer and yield to the scheduler.
    if (after.slot !== row.slot && after.slotReason === "quota or rate limit")
      deferred.add(row.platform);
    if (
      after.slot === row.slot &&
      after.status === "scheduled" &&
      result.now >= row.slot - 30 * minute
    )
      gated.set(row.platform, row.slot);
  }
  return result;
}

/** Give each account its own activity and retry budget. */
export async function checkAccountHealth(acts: PublishingActivities) {
  const ids = await acts.healthAccounts();
  return Promise.all(ids.map(async (id) => ({ id, ...(await acts.checkAccount(id)) })));
}
