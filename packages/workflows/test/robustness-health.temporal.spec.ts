// https://typescript.temporal.io/api/interfaces/client.ScheduleHandle#backfill
// https://vitest.dev/api/test
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { expect, it, vi } from "vitest";
import { ManualClock, HOUR } from "@studio/core";
import { DEMO_BRAND_ID, ensureAccount, getAccount } from "@studio/db";
import { createVideoAt, createTestDb } from "@studio/db/testing";
import {
  startPublishing,
  startPipeline,
  createRuntime,
  createStudioWorker,
  HEALTH_SCHEDULE_ID,
  syncPublishingSchedules,
} from "../src/index";

import { listOpenAlerts, getVideo, listPublications } from "@studio/db";
import { DiskStore } from "@studio/storage";
import { temporary } from "../../media/src/ffmpeg/run";
import { arrival, fixture } from "../../publisher/src/simulation";
import { temporalActivities } from "../src/temporal/activities";
import { dispatchPublishing } from "../src/temporal/publishing-dispatch";

it("runs consecutive six-hour health slots on the Studio worker", async () => {
  const env = await TestWorkflowEnvironment.createLocal();
  const db = await createTestDb();
  try {
    const clock = new ManualClock("2025-01-01T00:00:00Z");
    const rt = await createRuntime({}, { db, clock });
    const account = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "dry_run");
    const worker = await createStudioWorker(rt, env.nativeConnection);
    await syncPublishingSchedules(env.client);
    const schedule = env.client.schedule.getHandle(HEALTH_SCHEDULE_ID);
    const { info } = await schedule.describe();
    const times = info.nextActionTimes.slice(0, 4).map(Number);
    expect(times).toHaveLength(4);
    expect(times.slice(1).map((t, i) => t - times[i]!)).toEqual(Array(3).fill(6 * HOUR));
    await worker.runUntil(async () => {
      for (const valid of [true, false]) {
        clock.advance(6 * HOUR);
        rt.publisher.fake!.youtube.report.valid = valid;
        const at = +clock.now();
        // Backfill from the previous boundary (exclusive), leaving overlap policy intact.
        await schedule.backfill({
          start: new Date(at - 6 * HOUR + 1000),
          end: new Date(at + 1000),
        });
        await vi.waitFor(
          async () => {
            const current = await schedule.describe();
            expect(current.info.runningActions).toHaveLength(0);
            expect(current.info.recentActions.map((a) => a.scheduledAt)).toContainEqual(
              new Date(at),
            );
            expect(await getAccount(db, account.id)).toMatchObject({
              last_health_check_at: clock.now(),
              status: valid ? "active" : "paused",
            });
          },
          { timeout: 15000 },
        );
      }
    });
  } finally {
    await db.close();
    await env.teardown();
  }
});

it("joins concurrent and completed production starts for one video on Temporal", async () => {
  const env = await TestWorkflowEnvironment.createLocal();
  const db = await createTestDb();
  try {
    const rt = await createRuntime({}, { db });
    const id = await createVideoAt(db, "candidate");
    const worker = await createStudioWorker(rt, env.nativeConnection);
    const [one, two] = await Promise.all([
      startPipeline(env.client, id),
      startPipeline(env.client, id),
    ]);
    const run = (await one.describe()).runId;
    expect((await two.describe()).runId).toBe(run);
    await worker.runUntil(async () => {
      expect((await one.result()).state).toBe("candidate");
      expect((await (await startPipeline(env.client, id)).describe()).runId).toBe(run);
    });
  } finally {
    await db.close();
    await env.teardown();
  }
});

it("alerts after three failed delivery attempts and dispatches the orphan to completion", async () => {
  await temporary(async (dir) => {
    const env = await TestWorkflowEnvironment.createLocal();
    const db = await createTestDb();
    try {
      const clock = new ManualClock("2026-12-01T00:00:00Z");
      const rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
      const id = await arrival(db, clock, await fixture(dir));
      const rows = await rt.publisher.schedule(id);
      clock.set(rows[1]!.slot_at);
      const activities = temporalActivities(rt);
      const advance = activities.advancePublication.bind(activities);
      let calls = 0;
      activities.advancePublication = async (...args) => {
        if (++calls <= 3) throw new Error("simulated activity outage");
        const result = await advance(...args);
        const due = result.destinations.find((d) => d.status === "published")?.check;
        if (due) clock.set(new Date(due));
        return { ...result, now: +clock.now() };
      };
      const worker = await createStudioWorker(rt, env.nativeConnection, activities);
      const first = await startPublishing(env.client, id);
      const run = (await first.describe()).runId;
      await worker.runUntil(async () => {
        await expect(first.result()).rejects.toThrow();
        expect(calls).toBe(3);
        expect(await listOpenAlerts(db)).toMatchObject([
          { videoId: id, kind: "publishing_failed" },
        ]);
        expect((await getVideo(db, id))?.state).toBe("scheduled");
        await dispatchPublishing(env.client, rt);
        const next = env.client.workflow.getHandle(first.workflowId);
        expect((await next.describe()).runId).not.toBe(run);
        expect(await next.result()).toMatchObject({ state: "published" });
        expect((await listPublications(db, id)).map((p) => p.status)).toEqual([
          "confirmed",
          "confirmed",
        ]);
        expect(rt.publisher.fake!.youtube.posts).toHaveLength(1);
        expect(rt.publisher.fake!.instagram.posts).toHaveLength(1);
      });
    } finally {
      await db.close();
      await env.teardown();
    }
  });
});
