import type { VideoId } from "@studio/core";
import type { ResearchInput, ResearchResult } from "../research/types";

export interface DailyActivities {
  research(input: ResearchInput): Promise<ResearchResult>;
  dailyCapacity(input: ResearchInput): Promise<number>;
  registerSlate(
    input: ResearchInput,
    capacity: number,
    selected: VideoId[],
    held: VideoId[],
  ): Promise<void>;
  launchVideo(id: VideoId): Promise<void>;
  stopDay(input: ResearchInput, ids: VideoId[], detail: string, budget: boolean): Promise<void>;
  stopVideo(id: VideoId, detail: string): Promise<void>;
}

/** Hand off independent videos without waiting for operator decisions or delivery timers. */
export async function runDaily(acts: DailyActivities, input: ResearchInput, shortlist: VideoId[]) {
  let result: ResearchResult;
  let selected: VideoId[];
  try {
    result = await acts.research(input);
    if (result.stopped) {
      await acts.stopDay(
        input,
        shortlist,
        result.stopped.detail,
        result.stopped.stop === "over_budget",
      );
      return result;
    }
    const decided = new Set(result.ideas.map((idea) => idea.videoId));
    const missing = shortlist.filter((id) => !decided.has(id));
    if (missing.length) {
      await acts.stopDay(input, missing, "The editor returned no decision for this topic", false);
    } else if (
      !shortlist.length &&
      result.sources.length &&
      result.sources.every((source) => source.status !== "ok")
    ) {
      await acts.stopDay(input, [], "No research source was available", false);
      return result;
    }
    const capacity = await acts.dailyCapacity(input);
    if (!capacity) return result;
    selected = result.ideas
      .filter((i) => i.status === "approved")
      .slice(0, capacity)
      .map((i) => i.videoId);
    const held = result.ideas
      .filter((i) => i.status === "awaiting_operator" || i.status === "held_sensitive")
      .map((i) => i.videoId);
    await acts.registerSlate(input, capacity, selected, held);
  } catch (error) {
    await acts.stopDay(input, shortlist, "Daily research or handoff failed after retries", false);
    throw error;
  }
  await launchVideos(acts, selected);
  return result;
}

/** Isolate launch failures so a sibling can still start or resume. */
export async function launchVideos(
  acts: Pick<DailyActivities, "launchVideo" | "stopVideo">,
  selected: VideoId[],
) {
  for (const id of selected) {
    try {
      await acts.launchVideo(id);
    } catch {
      await acts.stopVideo(id, "Unable to start production after retries");
    }
  }
}
