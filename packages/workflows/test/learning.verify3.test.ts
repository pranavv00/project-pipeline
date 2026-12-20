// Adversarial checks of measuring and learning (third verification pass).
// https://vitest.dev/api/
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { DAY, HOUR, type PublishMode, type VideoId } from "@studio/core";
import {
  DEMO_BRAND_ID,
  acceptLesson,
  applyVideoEvent,
  ensureAccount,
  observations,
  performanceTrends,
  type Db,
} from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { startExperiment, type ExperimentPlan } from "../src/index";

let db: Db;
const first = Date.parse("2026-12-01T03:00:00Z");
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  await db.exec("TRUNCATE videos, accounts, lessons, learning_experiments CASCADE");
});
afterAll(() => db.close());

/** A confirmed YouTube post with a seven-day reading taken on the hour, then measured. */
async function measured(n: number, mode: PublishMode, views: number) {
  const id = await createVideoAt(db, "scheduled", { topic: "Story " + n });
  const account = await ensureAccount(db, DEMO_BRAND_ID, "youtube", mode);
  const at = new Date(first + n * DAY);
  const pub = await db.query<{ id: string }>(
    `INSERT INTO publications(video_id,account_id,platform,slot_at,published_at,status,platform_post_id,idempotency_key,style_version,mode)
     VALUES ($1,$2,'youtube',$3,$3,'confirmed',$4,$5,'news-v1',$6) RETURNING id`,
    [id, account.id, at, "post" + n, id + ":youtube", mode],
  );
  await db.query(
    "INSERT INTO metrics(publication_id,checkpoint,captured_at,stats) VALUES ($1,'7d',$2,$3::jsonb)",
    [pub.rows[0]!.id, new Date(+at + 168 * HOUR), JSON.stringify({ views })],
  );
  await applyVideoEvent(db, id, { type: "publish_confirmed" }, { actor: "test" });
  await applyVideoEvent(db, id, { type: "metrics_collected" }, { actor: "test" });
  return id;
}

it("accepts a lesson only on ten distinct, ordered videos and keeps simulated ones out of live prompts", async () => {
  const scope = { brandId: DEMO_BRAND_ID, mode: "dry_run" } as const;
  const ids: VideoId[] = [];
  for (let n = 0; n < 10; n++) ids.push(await measured(n, "dry_run", 100 + n * 10));
  const [trend] = performanceTrends(await observations(db, scope, "7d"));
  expect(trend?.videoIds).toEqual(ids);
  const at = new Date(first + 30 * DAY);
  const claim = { platform: "youtube", metric: "views", direction: "grew" } as const;
  const padded = [...ids.slice(0, 9), ids[0]!];
  expect(await acceptLesson(db, scope, { ...claim, videoIds: padded }, at)).toMatchObject({
    ok: false,
  });
  expect(
    await acceptLesson(db, scope, { ...claim, videoIds: [...ids].reverse() }, at),
  ).toMatchObject({ ok: false });
  expect(
    await acceptLesson(db, scope, { ...claim, direction: "dropped", videoIds: ids }, at),
  ).toMatchObject({ ok: false });
  expect(await acceptLesson(db, scope, { ...claim, videoIds: ids }, at)).toMatchObject({
    ok: true,
  });
  expect(await acceptLesson(db, scope, { ...claim, videoIds: ids }, at)).toMatchObject({
    ok: true,
  });
  const stored = await db.query<{ status: string; evidence_count: number }>(
    "SELECT status,evidence_count FROM lessons",
  );
  expect(stored.rows).toEqual([{ status: "retired", evidence_count: 10 }]);
  // The editor's live query (research/activities.ts) reads active lessons only.
  const live = await db.query(
    "SELECT statement FROM lessons WHERE brand_id=$1 AND status='active'",
    [DEMO_BRAND_ID],
  );
  expect(live.rows).toEqual([]);
  await expect(
    db.query(
      "INSERT INTO lessons(brand_id,mode,statement,evidence,evidence_count,status,note_path) VALUES ($1,'dry_run','x','{}'::jsonb,10,'active','demo/x.md')",
      [DEMO_BRAND_ID],
    ),
  ).rejects.toThrow();
});

it("ignores a seven-day reading that was not taken at seven days", async () => {
  const scope = { brandId: DEMO_BRAND_ID, mode: "dry_run" } as const;
  for (let n = 0; n < 10; n++) await measured(n, "dry_run", 100 + n * 10);
  await db.query("UPDATE metrics SET captured_at = captured_at + interval '2 hours'");
  expect(performanceTrends(await observations(db, scope, "7d"))).toEqual([]);
});

// BUG: the open-experiment unique index is per brand, not per brand and mode, so a simulated experiment blocks a live one.
it.fails("lets a live experiment start while a dry-run experiment is open", async () => {
  const videos: VideoId[] = [];
  for (let n = 0; n < 20; n++) videos.push(await createVideoAt(db, "candidate"));
  const plan = (mode: PublishMode, v: VideoId[]): ExperimentPlan => ({
    brandId: DEMO_BRAND_ID,
    mode,
    platform: "youtube",
    variable: "hook_style",
    metric: "views",
    arms: [
      { label: "question", videos: v.slice(0, 5) },
      { label: "number", videos: v.slice(5, 10) },
    ],
  });
  const now = new Date(first);
  expect(await startExperiment(db, plan("dry_run", videos.slice(0, 10)), now)).toBeTruthy();
  expect(await startExperiment(db, plan("live", videos.slice(10)), now)).toBeTruthy();
});

// BUG: nothing runs learning: no Temporal workflow, schedule or CLI command calls runLearning or learnBrand, so no stats are ever collected.
it.fails("binds learning to the worker or a command", async () => {
  const files = [
    "packages/workflows/src/temporal/workflows.ts",
    "packages/workflows/src/temporal/publishing-workflows.ts",
    "packages/workflows/src/temporal/worker.ts",
    "packages/workflows/src/temporal/main.ts",
    "apps/cli/src/commands/index.ts",
  ];
  const root = resolve(import.meta.dirname, "../../..");
  const text = (await Promise.all(files.map((f) => readFile(resolve(root, f), "utf8")))).join("\n");
  expect(text).toMatch(/runLearning|learnBrand|createLearningActivities/);
});
