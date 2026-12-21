import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "@temporalio/worker";
import { expect, it, vi } from "vitest";
import { VideoId } from "@studio/core";
import { publishVideo } from "../src/publishing/orchestration";

// Recorded with main's publishingWorkflow and stub activities via WorkflowHandle.fetchHistory.
// YouTube's unknown upload was due for lookup. The run is sleeping until Instagram's gate.
// https://typescript.temporal.io/api/classes/worker.Worker#runreplayhistory
it("replays an open pre-refactor publishing run through the peer timer", async () => {
  const history: unknown = JSON.parse(
    readFileSync(join(import.meta.dirname, "publishing-main.json"), "utf8"),
  );
  await Worker.runReplayHistory(
    { workflowsPath: join(import.meta.dirname, "../src/temporal/workflows.ts") },
    history,
  );
}, 30000);

it("resumes a legacy switch hold and defers its quota move", async () => {
  const videoId = VideoId.parse("00000000-0000-4000-8000-000000000001");
  const row = {
    platform: "youtube",
    status: "held",
    reason: "paused",
    slot: 0,
    check: null,
    updated: 0,
    slotReason: "next free with quota",
  };
  const result = {
    videoId,
    state: "scheduled",
    paused: false,
    now: 0,
    destinations: [row],
    detail: null,
  };
  const moved = {
    ...row,
    status: "scheduled",
    reason: null,
    slot: 86400000,
    slotReason: "quota or rate limit",
  };
  const wait = vi.fn().mockResolvedValue(false);
  const advancePublication = vi.fn().mockResolvedValue({ ...result, destinations: [moved] });
  await publishVideo(
    {
      scheduleVideo: vi.fn().mockResolvedValue(result),
      advancePublication,
      alertPublishingFailure: vi.fn(),
    },
    videoId,
    wait,
  );
  expect(advancePublication).toHaveBeenCalledExactlyOnceWith(videoId, "youtube");
  expect(wait).not.toHaveBeenCalled();
});
