import { expect, it, vi } from "vitest";
import type { CandidateId, VideoId } from "@studio/core";
import { DEMO_BRAND_ID } from "@studio/db";
import type { IdeaStatus, ResearchResult } from "../research/types";
import { runDaily, type DailyActivities } from "./orchestration";

const input = { brandId: DEMO_BRAND_ID, day: "2026-12-21" };
function fake(stopped?: ResearchResult["stopped"]) {
  const statuses: IdeaStatus[] = [
    "held_sensitive",
    "approved",
    "awaiting_operator",
    "rejected",
    "approved",
    "approved",
  ];
  const ideas = statuses.map((status, i) => ({
    status,
    videoId: String(i) as VideoId,
    candidateId: String(i) as CandidateId,
    topic: "test",
    reason: "fixture",
  }));
  return {
    research: vi.fn(() =>
      Promise.resolve({ day: input.day, sources: [], repeatsDropped: 0, ideas, stopped }),
    ),
    dailyCapacity: vi.fn(() => Promise.resolve(2)),
    registerSlate: vi.fn<DailyActivities["registerSlate"]>().mockResolvedValue(undefined),
    launchVideo: vi.fn<DailyActivities["launchVideo"]>().mockResolvedValue(undefined),
    stopDay: vi.fn<DailyActivities["stopDay"]>().mockResolvedValue(undefined),
    stopVideo: vi.fn<DailyActivities["stopVideo"]>().mockResolvedValue(undefined),
  } satisfies DailyActivities;
}

it("reserves the first approved ideas and continues when one launch fails", async () => {
  const acts = fake();
  acts.launchVideo.mockRejectedValueOnce(new Error("offline"));
  await runDaily(acts, input, []);
  expect(acts.registerSlate).toHaveBeenCalledWith(input, 2, ["1", "4"], ["0", "2"]);
  expect(acts.launchVideo.mock.calls).toEqual([["1"], ["4"]]);
  expect(acts.stopVideo).toHaveBeenCalledWith("1", expect.stringContaining("production"));
});

it("escalates the whole shortlist on a budget stop or exhausted research activity", async () => {
  const acts = fake({ stage: "analyst", stop: "over_budget", detail: "spent" });
  const slate = ["1", "2"] as VideoId[];
  await runDaily(acts, input, slate);
  expect(acts.stopDay).toHaveBeenCalledWith(input, slate, "spent", true);
  acts.research.mockRejectedValueOnce(new Error("offline"));
  await expect(runDaily(acts, input, slate)).rejects.toThrow("offline");
  expect(acts.stopDay).toHaveBeenCalledTimes(2);
  expect(acts.launchVideo).not.toHaveBeenCalled();
});

it("does not hand off a brand paused during research", async () => {
  const acts = fake();
  acts.dailyCapacity.mockResolvedValue(0);
  await runDaily(acts, input, []);
  expect(acts.registerSlate).not.toHaveBeenCalled();
  expect(acts.launchVideo).not.toHaveBeenCalled();
});

it("escalates a missing editorial decision without losing the rest of the slate", async () => {
  const acts = fake();
  const missing = "7" as VideoId;
  await runDaily(acts, input, [missing]);
  expect(acts.stopDay).toHaveBeenCalledWith(
    input,
    [missing],
    expect.stringContaining("no decision"),
    false,
  );
  expect(acts.launchVideo).toHaveBeenCalledTimes(2);
});
