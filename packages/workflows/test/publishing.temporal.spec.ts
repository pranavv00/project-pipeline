// https://typescript.temporal.io/api/classes/testing.TestWorkflowEnvironment#createlocal
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DiskStore } from "@studio/storage";
import { ManualClock } from "@studio/core";
import { createTestDb } from "@studio/db/testing";
import { setPublishingPaused, getAccount } from "@studio/db";
import { arrival, fixture } from "../../publisher/src/simulation";
import {
  createRuntime,
  createStudioWorker,
  HEALTH_SCHEDULE_ID,
  DISPATCH_SCHEDULE_ID,
  publishingWorkflowId,
  startPublishing,
  syncPublishingSchedules,
} from "../src/index";
import { temporalActivities } from "../src/temporal/activities";

it("joins open and closed videos, resumes a hold and runs scheduled account checks", async () => {
  const env = await TestWorkflowEnvironment.createLocal();
  const db = await createTestDb();
  const dir = await mkdtemp(join(tmpdir(), "temporal-publish-"));
  try {
    const clock = new ManualClock("2026-12-01T00:00:00Z");
    const rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
    const id = await arrival(db, clock, await fixture(dir));
    const slots = await rt.publisher.schedule(id);
    clock.set(slots[0]!.slot_at);
    await setPublishingPaused(db, true, clock.now());
    const activities = temporalActivities(rt);
    const schedule = vi.spyOn(activities, "scheduleVideo");
    const advance = activities.advancePublication.bind(activities);
    // Leave a short real Temporal timer while advancing the worker's manual
    // clock to the receipt deadline. All dispatch and confirmation I/O is real.
    activities.advancePublication = async (...args) => {
      const result = await advance(...args);
      // Release YouTube while the workflow is waiting for Instagram's later gate.
      if (result.destinations[0]?.status === "published") {
        const due = result.destinations[0].check!;
        clock.set(new Date(due));
        return { ...result, now: due - 20 };
      }
      if (
        result.destinations[0]?.status === "confirmed" &&
        result.destinations[1]?.status === "scheduled"
      ) {
        clock.set(slots[1]!.slot_at);
        return { ...result, now: +clock.now() };
      }
      if (result.destinations[1]?.status === "published") {
        const due = result.destinations[1].check!;
        clock.set(new Date(due));
        return { ...result, now: due - 20 };
      }
      return result;
    };
    const worker = await createStudioWorker(rt, env.nativeConnection, activities);
    const first = await startPublishing(env.client, id);
    const second = await startPublishing(env.client, id);
    const run = (await first.describe()).runId;
    expect(first.workflowId).toBe(publishingWorkflowId(id));
    expect((await second.describe()).runId).toBe(run);
    await worker.runUntil(async () => {
      await vi.waitFor(
        async () => expect((await db.query("SELECT * FROM publishing_waits")).rows.length).toBe(1),
        { timeout: 10000 },
      );
      await syncPublishingSchedules(env.client);
      await syncPublishingSchedules(env.client);
      const health = env.client.schedule.getHandle(HEALTH_SCHEDULE_ID);
      expect((await health.describe()).spec.intervals?.[0]?.every).toBe(21600000);
      expect(rt.publisher.fake!.youtube.posts).toHaveLength(0);
      await setPublishingPaused(db, false, clock.now());
      await env.client.schedule.getHandle(DISPATCH_SCHEDULE_ID).trigger();
      expect((await first.result()).state).toBe("published");
      const third = await startPublishing(env.client, id);
      expect((await third.describe()).runId).toBe(run);
      expect(await third.result()).toEqual(await second.result());
      expect(schedule).toHaveBeenCalledTimes(2);
      expect(rt.publisher.fake!.youtube.posts).toHaveLength(1);
      expect(rt.publisher.fake!.youtube.posts[0]?.at).toEqual(slots[0]!.slot_at);
      expect(rt.publisher.fake!.instagram.posts).toHaveLength(1);
      rt.publisher.fake!.youtube.report.valid = false;
      await health.trigger();
      await vi.waitFor(
        async () => expect((await getAccount(db, slots[0]!.account_id)).status).toBe("paused"),
        { timeout: 10000 },
      );
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
    await db.close();
    await env.teardown();
  }
});
