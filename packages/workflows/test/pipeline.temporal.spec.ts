// https://typescript.temporal.io/api/classes/testing.TestWorkflowEnvironment#createlocal
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { expect, it, vi } from "vitest";
import { ManualClock, type VideoId } from "@studio/core";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import {
  pipelineActivities,
  type PublishingResult,
  decideVideo,
  createRuntime,
  createStudioWorker,
  startPipeline,
  productionWorkflowId,
  syncPublishingSchedules,
  LEARNING_SCHEDULE_ID,
} from "../src/index";
import { temporalActivities } from "../src/temporal/activities";
import { temporary } from "../../media/src/ffmpeg/run";
import { setup } from "../src/pipeline/fixture";
import { dispatchPublishing } from "../src/temporal/publishing-dispatch";
import { applyVideoEvent } from "@studio/db";

it("joins open and closed pipelines and runs the hourly learning schedule", async () => {
  const env = await TestWorkflowEnvironment.createLocal();
  const db = await createTestDb();
  try {
    const clock = new ManualClock("2026-12-21T08:00:00Z");
    const rt = await createRuntime({}, { db, clock });
    const id = await createVideoAt(db, "approved");
    const activities = temporalActivities(rt);
    const produce = vi.spyOn(activities, "produceStage").mockImplementation(async (videoId) => {
      await applyVideoEvent(
        db,
        videoId,
        { type: "escalated", reason: "stage_failed" },
        { actor: "producer", at: clock.now(), detail: "fixture stop" },
      );
    });
    const tick = vi.spyOn(activities, "learnScheduledBrand");
    const worker = await createStudioWorker(rt, env.nativeConnection, activities);
    const first = await startPipeline(env.client, id);
    const second = await startPipeline(env.client, id);
    expect(first.workflowId).toBe(productionWorkflowId(id));
    const run = (await first.describe()).runId;
    expect((await second.describe()).runId).toBe(run);
    await worker.runUntil(async () => {
      expect(await first.result()).toMatchObject({ state: "needs_human", stoppedAt: "production" });
      const closed = await startPipeline(env.client, id);
      expect((await closed.describe()).runId).toBe(run);
      expect(produce).toHaveBeenCalledTimes(1);
      await decideVideo(db, id, { type: "release", to: "approved" }, clock.now());
      const resumed = await startPipeline(env.client, id, db);
      expect(resumed.workflowId).toBe(first.workflowId);
      expect((await resumed.describe()).runId).not.toBe(run);
      expect((await resumed.result()).state).toBe("needs_human");
      expect(produce).toHaveBeenCalledTimes(2);
      await syncPublishingSchedules(env.client);
      await syncPublishingSchedules(env.client);
      const schedule = env.client.schedule.getHandle(LEARNING_SCHEDULE_ID);
      expect((await schedule.describe()).spec.intervals?.[0]?.every).toBe(3600000);
      await schedule.trigger();
      await vi.waitFor(() => expect(tick).toHaveBeenCalled(), { timeout: 10000 });
    });
  } finally {
    await db.close();
    await env.teardown();
  }
});

it("joins a dispatcher that wins the race and measures both confirmed posts", () =>
  temporary(async (dir) => {
    const { rt, id, clock, options } = await setup(dir);
    const env = await TestWorkflowEnvironment.createLocal();
    try {
      const activities = { ...temporalActivities(rt), ...pipelineActivities(rt, options) };
      const request = activities.requestDelivery.bind(activities);
      activities.requestDelivery = async (video) => {
        await dispatchPublishing(env.client, rt);
        await request(video);
      };
      // Collapse slot waits while keeping both workflows, activities and receipts real.
      const advanceClock = (snapshot: PublishingResult) => {
        const due = snapshot.destinations.flatMap((d) =>
          d.status === "scheduled"
            ? [d.slot]
            : d.status === "published" && d.check
              ? [d.check]
              : [],
        );
        if (due.length) clock.set(new Date(Math.min(...due)));
        return { ...snapshot, now: +clock.now() };
      };
      const schedule = activities.scheduleVideo.bind(activities);
      const advance = activities.advancePublication.bind(activities);
      const scheduled = vi.fn(async (video: VideoId) => advanceClock(await schedule(video)));
      activities.scheduleVideo = scheduled;
      activities.advancePublication = async (video, platform) =>
        advanceClock(await advance(video, platform));
      const next = activities.nextMeasurement.bind(activities);
      activities.nextMeasurement = async (video) => {
        const result = await next(video);
        if (!result.next) return result;
        clock.set(new Date(result.next.at));
        return { ...result, now: result.next.at - 5 };
      };
      const worker = await createStudioWorker(rt, env.nativeConnection, activities);
      await worker.runUntil(async () => {
        const handle = await startPipeline(env.client, id);
        expect(await handle.result()).toMatchObject({ state: "measured" });
        expect(scheduled).toHaveBeenCalledTimes(1);
        expect(rt.publisher.fake!.youtube.posts).toHaveLength(1);
        expect(rt.publisher.fake!.instagram.posts).toHaveLength(1);
      });
    } finally {
      await rt.db.close();
      await env.teardown();
    }
  }));
