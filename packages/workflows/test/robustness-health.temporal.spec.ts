// https://typescript.temporal.io/api/interfaces/client.ScheduleHandle#backfill
// https://vitest.dev/api/test
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { expect, it, vi } from "vitest";
import { ManualClock, HOUR } from "@studio/core";
import { DEMO_BRAND_ID, ensureAccount, getAccount } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import {
  createRuntime,
  createStudioWorker,
  HEALTH_SCHEDULE_ID,
  syncPublishingSchedules,
} from "../src/index";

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

// Only productionWorkflowId exists. No production starter or worker binding is registered.
it.todo("joins concurrent and completed production starts for one video on Temporal");
