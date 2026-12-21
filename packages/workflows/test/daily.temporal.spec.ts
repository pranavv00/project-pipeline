import { TestWorkflowEnvironment } from "@temporalio/testing";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { ManualClock, createLogger } from "@studio/core";
import {
  DEMO_BRAND_ID,
  getVideo,
  seedDemo,
  listOpenAlerts,
  listPublications,
  listVideos,
  setPublishingPaused,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";

import { temporary } from "../../media/src/ffmpeg/run";
import { runDay } from "../../../apps/cli/src/commands/run-day";
import { approveCommand } from "../../../apps/cli/src/commands/approve";
import {
  createRuntime,
  createStudioWorker,
  dailyStatus,
  pipelineActivities,
  productionWorkflowId,
  researchScheduleId,
  startResearch,
  STUDIO_QUEUE,
  syncResearchSchedules,
  type Runtime,
} from "../src/index";
import { temporalActivities } from "../src/temporal/activities";
import { setup } from "../src/pipeline/fixture";

let env: TestWorkflowEnvironment;
const brand = { id: DEMO_BRAND_ID, paused: false };
beforeAll(async () => {
  env = await TestWorkflowEnvironment.createLocal();
});
afterAll(async () => {
  await env?.teardown();
});

async function runtime(db: Db) {
  return createRuntime(
    {},
    { db, clock: new ManualClock("2026-12-21T08:00:00Z"), log: createLogger(() => undefined) },
  );
}

it("creates and edits the local calendar and removes the paused brand", async () => {
  const db = await createTestDb();
  try {
    await syncResearchSchedules(env.client, db);
    expect(await dailyStatus(env.client, db)).toEqual([
      expect.stringContaining("07:00 Asia/Kolkata  active  next 20"),
    ]);
    await db.exec(
      `UPDATE brands SET profile=profile || '{"dailyStartTime":"08:15","timezone":"Europe/London"}'::jsonb`,
    );
    await seedDemo(db);
    await syncResearchSchedules(env.client, db);
    expect(await dailyStatus(env.client, db)).toEqual([
      expect.stringContaining("08:15 Europe/London"),
    ]);
    await db.exec("UPDATE brands SET paused=true");
    await syncResearchSchedules(env.client, db);
    expect(await dailyStatus(env.client, db)).toEqual(["demo  unscheduled  paused  next —"]);
    await expect(
      env.client.schedule.getHandle(researchScheduleId(brand.id)).describe(),
    ).rejects.toThrow();
  } finally {
    await db.close();
  }
});

async function outcome(rt: Runtime) {
  return (await listVideos(rt.db))
    .map(({ topic, state, holdReason, stateDetail }) => ({ topic, state, holdReason, stateDetail }))
    .sort((a, b) => a.topic.localeCompare(b.topic));
}

it("matches run-day on the recorded demo", async () => {
  const rt = await runtime(await createTestDb());
  const local = await runtime(await createTestDb());
  const ctx = {
    values: { brand: "demo", day: "2026-12-23" },
    args: [],
    rt: local,
    out: vi.fn(),
    fail: () => 1,
  };
  try {
    expect(await runDay(ctx)).toBe(0);
    const worker = await createStudioWorker(rt, env.nativeConnection);
    const handle = (await startResearch(env.client, brand, "2026-12-23"))!;
    await worker.runUntil(handle.result());
    expect(await outcome(rt)).toEqual(await outcome(local));
  } finally {
    await local.db.close();
    await rt.db.close();
  }
});

it("resumes across a worker restart, joins duplicate days and alerts on exhausted production", async () => {
  const rt = await runtime(await createTestDb());
  try {
    await rt.db.exec("UPDATE brands SET autonomy_mode='automatic'");
    const activities = temporalActivities(rt);
    const scout = vi.spyOn(activities, "scout");
    const produce = vi
      .spyOn(activities, "produceStage")
      .mockRejectedValue(new Error("render unavailable"));
    const launch = vi.spyOn(activities, "launchVideo");
    const register = activities.registerSlate.bind(activities);
    activities.registerSlate = async (...args) => {
      await register(...args);
      first.shutdown();
    };
    const first = await createStudioWorker(rt, env.nativeConnection, activities);
    const start = () => startResearch(env.client, brand, "2026-12-22");
    const handle = (await start())!;
    const duplicate = (await start())!;
    await first.run();
    expect((await handle.describe()).status.name).toBe("RUNNING");
    const second = await createStudioWorker(rt, env.nativeConnection, {
      ...activities,
      registerSlate: register,
    });
    await second.runUntil(async () => {
      const result = await handle.result();
      expect(await duplicate.result()).toEqual(result);
      expect(await (await start())!.result()).toEqual(result);
      const id = result.ideas.find((i) => i.status === "approved")!.videoId;
      await env.client.workflow.getHandle(productionWorkflowId(id)).result();
      expect(await getVideo(rt.db, id)).toMatchObject({
        state: "needs_human",
        holdReason: "stage_failed",
      });
      expect(await listOpenAlerts(rt.db)).toContainEqual(expect.objectContaining({ videoId: id }));
      expect(scout).toHaveBeenCalledTimes(1);
      expect(launch).toHaveBeenCalledTimes(1);
      expect(produce).toHaveBeenCalledTimes(3);
    });
  } finally {
    await rt.db.close();
  }
});

it("moves the whole shortlist into the inbox on a returned budget stop", async () => {
  const rt = await runtime(await createTestDb());
  try {
    const activities = temporalActivities(rt);
    vi.spyOn(activities, "decideTopics").mockResolvedValue({
      ok: false,
      stop: "over_budget",
      detail: "daily limit",
    });
    const worker = await createStudioWorker(rt, env.nativeConnection, activities);
    const handle = (await startResearch(env.client, brand, "2026-12-24"))!;
    await worker.runUntil(handle.result());
    const videos = await listVideos(rt.db);
    expect(videos.length).toBeGreaterThan(0);
    expect(
      videos.every((v) => v.state === "needs_human" && v.holdReason === "budget_exceeded"),
    ).toBe(true);
    expect(await listOpenAlerts(rt.db)).toContainEqual(
      expect.objectContaining({ kind: "research_stopped" }),
    );
  } finally {
    await rt.db.close();
  }
});

it("picks up a later CLI approval with publishing paused and respects the original cap", () =>
  temporary(async (dir) => {
    const fixture = await setup(dir, [], false);
    const { rt } = fixture;
    const ctx = { values: {}, rt, out: vi.fn(), fail: () => 1 };
    try {
      const activities = { ...temporalActivities(rt), ...pipelineActivities(rt, fixture.options) };
      const worker = await createStudioWorker(rt, env.nativeConnection, activities);
      await worker.runUntil(async () => {
        const handle = (await startResearch(env.client, brand, "2026-12-21"))!;
        const result = await handle.result();
        expect(fixture.driver).not.toHaveBeenCalled();
        const held = result.ideas.filter((i) => i.status === "awaiting_operator");
        const id = held[1]!.videoId;
        await setPublishingPaused(rt.db, true, rt.clock.now());
        for (const video of [id, held[0]!.videoId])
          expect(await approveCommand.run({ ...ctx, rt, args: [video] })).toBe(0);
        await env.client.workflow.execute("dispatchPublishingWorkflow", {
          taskQueue: STUDIO_QUEUE,
          workflowId: "test-release",
        });
        await env.client.workflow.getHandle(productionWorkflowId(id)).result();
        expect(fixture.driver).toHaveBeenCalledTimes(1);
        expect(await getVideo(rt.db, id)).toMatchObject({
          heldFrom: "packaged",
          holdReason: "awaiting_approval",
        });
        expect((await getVideo(rt.db, held[0]!.videoId))?.state).toBe("approved");
        expect(await approveCommand.run({ ...ctx, args: [id] })).toBe(0);
        await env.client.workflow.execute("dispatchPublishingWorkflow", {
          taskQueue: STUDIO_QUEUE,
          workflowId: "test-sign-off",
        });
        await vi.waitFor(
          async () => {
            expect(await listPublications(rt.db, id)).toHaveLength(2);
          },
          { timeout: 10000 },
        );
        expect(fixture.driver).toHaveBeenCalledTimes(1);
        expect(rt.publisher.fake!.youtube.posts).toHaveLength(0);
        expect(rt.publisher.fake!.instagram.posts).toHaveLength(0);
      });
    } finally {
      await rt.db.close();
    }
  }));
