import { TestWorkflowEnvironment } from "@temporalio/testing";
import { ScheduleNotFoundError } from "@temporalio/client";
import { createOfflineRunner, FakeEmbedder, fixtureSources } from "@studio/agents";
import { ManualClock, createLogger, type BrandId } from "@studio/core";
import { DEMO_BRAND_ID, getResearchRun, listBrands, type Db } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  createRuntime,
  createStudioWorker,
  researchScheduleId,
  runResearch,
  startResearch,
  syncResearchSchedules,
  type ResearchResult,
  type Runtime,
} from "../src/index";
import { temporalActivities } from "../src/temporal/activities";

let env: TestWorkflowEnvironment;
let rt: Runtime;
const demo = { id: DEMO_BRAND_ID, paused: false };

beforeAll(async () => {
  // Native ARM support and the full Schedule service, without Docker or Rosetta.
  // https://typescript.temporal.io/api/classes/testing.TestWorkflowEnvironment#createlocal
  env = await TestWorkflowEnvironment.createLocal();
});
afterAll(async () => {
  await env?.teardown();
});

async function fixtureRuntime() {
  const db = await createTestDb();
  // With the fixture clock frozen, listVideos breaks score and time ties by
  // video UUID. Give both databases the same IDs so their ranking inputs agree.
  await db.exec(`CREATE SEQUENCE fixture_video;
    ALTER TABLE videos ALTER COLUMN id SET DEFAULT
      ('00000000-0000-4000-8000-' || lpad(nextval('fixture_video')::text, 12, '0'))::uuid`);
  const clock = new ManualClock("2026-12-21T08:00:00Z");
  return createRuntime(
    {},
    {
      db,
      clock,
      log: createLogger(() => undefined),
      embedder: new FakeEmbedder(),
      sources: fixtureSources(),
      agents: createOfflineRunner({ db, clock }),
    },
  );
}

beforeEach(async () => {
  rt = await fixtureRuntime();
});
afterEach(() => rt.db.close());

it("joins a running day and returns the finished run without executing again", async () => {
  const day = "2026-12-20";
  const activities = temporalActivities(rt);
  const scout = vi.spyOn(activities, "scout").mockResolvedValue({
    sources: [],
    shortlist: [],
    repeatsDropped: 0,
  });
  const begin = vi.spyOn(activities, "beginResearch");
  const complete = vi.spyOn(activities, "completeResearch");
  const worker = await createStudioWorker(rt, env.nativeConnection, activities);
  // No worker is polling yet, so the second start is guaranteed to hit an open execution.
  const first = (await startResearch(env.client, demo, day))!;
  const second = (await startResearch(env.client, demo, day))!;
  const runId = (await first.describe()).runId;
  expect((await second.describe()).runId).toBe(runId);
  await worker.runUntil(async () => {
    const result = await first.result();
    expect(await second.result()).toEqual(result);
    const third = (await startResearch(env.client, demo, day))!;
    expect((await third.describe()).runId).toBe(runId);
    expect(await third.result()).toEqual(result);
  });
  for (const activity of [begin, scout, complete]) expect(activity).toHaveBeenCalledTimes(1);
});

// Candidate UUIDs are still random. Verify both IDs belong to the
// same idea, then compare by the recorded source key and every editorial field.
async function comparable(db: Db, result: ResearchResult) {
  const { rows } = await db.query<{
    video: string;
    candidate: string;
    source: string;
    item: string;
  }>(
    `SELECT v.id AS video, c.id AS candidate, c.source, c.source_item_id AS item
     FROM videos v JOIN candidates c ON c.id = v.candidate_id`,
  );
  const ideas = result.ideas.map(({ videoId, candidateId, ...idea }) => {
    const row = rows.find((r) => r.video === videoId && r.candidate === candidateId);
    expect(row).toBeDefined();
    return { ...idea, videoId, source: row!.source, item: row!.item };
  });
  return { ...result, ideas };
}

it.each([0, 2])("matches the local demo after %i thrown editor errors", async (failures) => {
  const day = failures ? "2026-12-22" : "2026-12-21";
  const local = await fixtureRuntime();
  try {
    const { alreadyRan, ...expected } = await runResearch(local, { brandSlug: "demo", day });
    expect(alreadyRan).toBe(false);
    const activities = temporalActivities(rt);
    const decide = vi.spyOn(activities, "decideTopics");
    for (let i = 0; i < failures; i++) decide.mockRejectedValueOnce(new Error("unavailable"));
    const worker = await createStudioWorker(rt, env.nativeConnection, activities);
    const handle = (await startResearch(env.client, demo, day))!;
    const actual = await worker.runUntil(handle.result());
    expect(decide).toHaveBeenCalledTimes(failures + 1);
    expect(actual.ideas).toHaveLength(10);
    expect(await comparable(rt.db, actual)).toEqual(await comparable(local.db, expected));
    expect(await getResearchRun(rt.db, demo.id, day)).toMatchObject({
      status: "done",
      result: actual,
    });
  } finally {
    await local.db.close();
  }
});

it("records a returned agent stop without retrying it", async () => {
  const day = "2026-12-23";
  const activities = temporalActivities(rt);
  const stop = { stop: "over_budget", detail: "Daily budget spent" } as const;
  const decide = vi.spyOn(activities, "decideTopics").mockResolvedValue({ ok: false, ...stop });
  const alert = vi.spyOn(activities, "alertResearchStopped");
  const worker = await createStudioWorker(rt, env.nativeConnection, activities);
  const handle = (await startResearch(env.client, demo, day))!;
  const result = await worker.runUntil(handle.result());
  expect(result.stopped).toEqual({ stage: "editor_in_chief", ...stop });
  expect(decide).toHaveBeenCalledTimes(1);
  expect(alert).toHaveBeenCalledTimes(1);
  expect(await getResearchRun(rt.db, demo.id, day)).toMatchObject({ status: "done", result });
});

it("reconciles one local schedule per active brand and removes newly paused brands", async () => {
  await rt.db.exec(`INSERT INTO brands (slug, name, language, profile, paused)
    SELECT slug || '-second', name, language, profile, false FROM brands
    UNION ALL SELECT slug || '-paused', name, language, profile, true FROM brands`);
  const brands = await listBrands(rt.db);
  const schedule = (id: BrandId) => env.client.schedule.getHandle(researchScheduleId(id));
  await syncResearchSchedules(env.client, rt.db, "07:35");
  await syncResearchSchedules(env.client, rt.db, "07:35");
  await vi.waitFor(
    async () => {
      const ids: string[] = [];
      for await (const entry of env.client.schedule.list()) ids.push(entry.scheduleId);
      const expected = brands.filter((b) => !b.paused).map((b) => researchScheduleId(b.id));
      expect(ids.sort()).toEqual(expected.sort());
    },
    { timeout: 5000 },
  );
  for (const brand of brands) {
    const handle = schedule(brand.id);
    if (brand.paused) {
      await expect(handle.describe()).rejects.toBeInstanceOf(ScheduleNotFoundError);
      expect(await startResearch(env.client, brand, "2026-12-21")).toBeUndefined();
      continue;
    }
    const description = await handle.describe();
    expect(description.info.lastUpdatedAt).toBeUndefined();
    expect(description.spec.timezone).toBe(brand.profile.timezone);
    expect(description.spec.calendars).toMatchObject([
      { hour: [{ start: 7 }], minute: [{ start: 35 }] },
    ]);
  }
  await rt.db.query("UPDATE brands SET paused = true WHERE id = $1", [demo.id]);
  await syncResearchSchedules(env.client, rt.db, "08:45");
  await expect(schedule(demo.id).describe()).rejects.toBeInstanceOf(ScheduleNotFoundError);
  const active = (await listBrands(rt.db)).find((b) => !b.paused)!;
  expect((await schedule(active.id).describe()).spec.calendars).toMatchObject([
    { hour: [{ start: 8 }], minute: [{ start: 45 }] },
  ]);
  await schedule(active.id).delete();
});

it("dispatches the scheduled local day and deduplicates a manual start", async () => {
  await syncResearchSchedules(env.client, rt.db, "01:15");
  const schedule = env.client.schedule.getHandle(researchScheduleId(demo.id));
  // 01:15 in Kolkata is 19:45 UTC on the previous date.
  await schedule.backfill({
    start: new Date("2025-01-01T19:40:00Z"),
    end: new Date("2025-01-01T19:50:00Z"),
  });
  const activities = temporalActivities(rt);
  const scout = vi.spyOn(activities, "scout").mockResolvedValue({
    sources: [],
    shortlist: [],
    repeatsDropped: 0,
  });
  const worker = await createStudioWorker(rt, env.nativeConnection, activities);
  await worker.runUntil(async () => {
    const day = "2025-01-02";
    await vi.waitFor(
      async () => {
        expect((await getResearchRun(rt.db, demo.id, day))?.status).toBe("done");
      },
      { timeout: 10000 },
    );
    const manual = (await startResearch(env.client, demo, day))!;
    expect((await manual.result()).day).toBe(day);
    expect(scout).toHaveBeenCalledTimes(1);
  });
});
