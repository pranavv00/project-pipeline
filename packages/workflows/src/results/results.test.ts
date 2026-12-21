import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { DAY, HOUR, ManualClock, type PublishMode } from "@studio/core";
import { brandResults, DEMO_BRAND_ID, ensureAccount, setResultSlots, type Db } from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { reviewedVideo } from "../../../publisher/test/reviewed";
import { arrival } from "../../../publisher/src/simulation";
import { createRuntime } from "../runtime";
import { createVariantActivities } from "./activities";
import { runVariantTest, type VariantPlan } from "./orchestration";

const scope = { brandId: DEMO_BRAND_ID, mode: "dry_run" } as const;
const epoch = Date.parse("2026-11-01T03:00:00Z");
async function post(
  db: Db,
  at: number,
  views: number[],
  mode: PublishMode = "dry_run",
  platform: "youtube" | "instagram" = "youtube",
) {
  const id = await createVideoAt(db, "scheduled", { topic: "Post " + at });
  const account = await ensureAccount(db, DEMO_BRAND_ID, platform, mode);
  const { rows } = await db.query<{ id: string }>(
    `
    INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,published_at,status,mode)
    VALUES ($1,$2,$3,$4,$5,$5,'confirmed',$6) RETURNING id`,
    [id, account.id, platform, id, new Date(at), mode],
  );
  for (const [i, value] of views.entries()) {
    await db.query(
      "INSERT INTO metrics(publication_id,checkpoint,captured_at,stats) VALUES($1,$2,$3,$4::jsonb)",
      [
        rows[0]!.id,
        ["24h", "72h", "7d"][i],
        new Date(at + [24, 72, 168][i]! * HOUR),
        JSON.stringify({ views: value }),
      ],
    );
  }
  return id;
}

it("uses same-age peers even after they mature, with separate modes and platforms", async () => {
  const db = await createTestDb();
  try {
    const at = new Date(epoch + 15 * DAY);
    for (let i = 1; i <= 9; i++) await post(db, epoch + i * DAY, [24, 96 * i]);
    await post(db, epoch, [24, 99999], "live");
    await post(db, epoch, [24, 99999], "dry_run", "instagram");
    expect((await brandResults(db, scope, at)).best).toBeNull();
    const best = await post(db, epoch + 12 * DAY, [24, 960]);
    const young = await post(db, +at - HOUR, []);
    const rows = await brandResults(db, scope, at);
    expect(rows.posts).toHaveLength(12);
    expect(rows.posts[0]).toMatchObject({
      videoId: young,
      ageHours: 1,
      views: null,
      viewsPerHour: null,
      multiple: null,
    });
    expect(rows.best).toMatchObject({
      videoId: best,
      ageHours: 72,
      views: 960,
      viewsPerHour: 19.5,
      median: 528,
      multiple: 960 / 528,
    });
    expect(rows.worst?.multiple).toBe(96 / 528);
    expect(rows.daily[0]).toMatchObject({ views: null, posts: 1, measured: 0 });
    expect(
      rows.weekly.filter((r) => r.platform === "youtube").reduce((s, r) => s + (r.views ?? 0), 0),
    ).toBe(5280);
    const live = await brandResults(db, { ...scope, mode: "live" }, at);
    expect(live.posts).toHaveLength(1);
    expect(live.posts[0]).toMatchObject({ views: 99999, multiple: null });
  } finally {
    await db.close();
  }
});

async function setup() {
  const db = await createTestDb();
  const clock = new ManualClock("2026-12-01T00:00:00Z");
  const dir = await mkdtemp(join(tmpdir(), "results-"));
  const store = new DiskStore(dir);
  await store.put("demo.mp4", Buffer.from("test"));
  const rt = await createRuntime({ PUBLISH_MODE: "dry_run" }, { db, clock, store });
  return {
    db,
    clock,
    rt,
    close: async () => {
      await db.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
it("prefers the stronger local configured hour at ten, keeps the earlier one at nine or when disabled", async () => {
  const { db, clock, rt, close } = await setup();
  try {
    await db.query(`UPDATE brands SET profile=jsonb_insert(profile,'{postingSlots,0}',$1::jsonb)`, [
      JSON.stringify({ platform: "youtube", days: [0, 1, 2, 3, 4, 5, 6], time: "08:30" }),
    ]);
    for (let i = 0; i < 10; i++) await post(db, epoch + i * DAY, [1, 2, 10]);
    for (let i = 0; i < 9; i++) await post(db, epoch + i * DAY + 10 * HOUR, [1, 2, 20]);
    async function book(n: number) {
      const id = await arrival(db, clock, 4, n);
      const rows = await rt.publisher.schedule(id);
      await rt.publisher.pull(id);
      const yt = rows.find((p) => p.platform === "youtube")!;
      return (
        await db.query("SELECT slot_at,slot_rule,slot_sample FROM publications WHERE id=$1", [
          yt.id,
        ])
      ).rows[0];
    }
    const configured = {
      slot_at: new Date("2026-12-01T03:00Z"),
      slot_rule: "configured",
      slot_sample: null,
    };
    expect(await book(1)).toEqual(configured);
    await post(db, epoch + 9 * DAY + 10 * HOUR, [1, 2, 20]);
    expect(await book(2)).toEqual({
      slot_at: new Date("2026-12-01T13:00Z"),
      slot_rule: "results",
      slot_sample: 10,
    });
    await setResultSlots(db, DEMO_BRAND_ID, false);
    expect(await book(3)).toEqual(configured);
  } finally {
    await close();
  }
});

it("alternates two equal windows, excludes other tests and records paired evidence and quota once", async () => {
  const { db, clock, rt, close } = await setup();
  try {
    const acts = createVariantActivities(rt);
    const fake = rt.publisher.fake!.youtube;
    const wait = async (due: number) => {
      clock.set(new Date(due));
      await Promise.resolve();
    };
    for (let i = 1; i <= 10; i++) {
      const videoId = await reviewedVideo(db, clock, 4, "dry_run");
      await rt.publisher.schedule(videoId);
      await db.query(
        "UPDATE publications SET status='confirmed',platform_post_id=$2,published_at=$3 WHERE video_id=$1 AND platform='youtube'",
        [videoId, "post" + i, clock.now()],
      );
      const plan: VariantPlan = {
        ...scope,
        videoId,
        series: "news vs updates",
        platform: "youtube",
        kind: "cover",
        variants: ["cover.jpg", "a.jpg"],
        minutes: 60,
        operatorApproved: true,
      };
      fake.rates.push(10, i === 10 ? 30 : 20);
      const id = await acts.register(plan);
      expect(id).toBeTruthy();
      expect(await acts.register({ ...plan, series: "another pair" })).toBeNull();
      expect(await acts.advance(id!)).toEqual({ status: "waiting", due: +clock.now() + HOUR });
      const outcome = await runVariantTest(acts, plan, wait);
      expect(outcome).toMatchObject({
        status: "finished",
        result: { n: i, a: 10, b: i === 10 ? 30 : 20, winner: i === 10 ? "B" : null },
      });
      expect(await acts.advance(id!)).toEqual(outcome);
      if (i === 10) {
        expect(outcome).toMatchObject({ result: { meanDifference: 11, spread: Math.sqrt(10) } });
        expect(
          await runVariantTest(
            acts,
            { ...plan, series: "updates vs highlights", variants: ["a.jpg", "b.jpg"] },
            wait,
          ),
        ).toMatchObject({ result: { n: 1, winner: null } });
      }
    }
    expect((await brandResults(db, scope, clock.now())).posts[0]?.title).toBe("Tech 0");
    expect(fake.changes.slice(0, 2).map((c) => c.value)).toEqual(["cover.jpg", "a.jpg"]);
    expect(fake.changes.slice(-2).map((c) => c.value)).toEqual(["a.jpg", "b.jpg"]);
    expect(
      (
        await db.query(
          "SELECT kind,sum(units) AS units FROM quota_ledger GROUP BY kind ORDER BY kind",
        )
      ).rows,
    ).toEqual([{ kind: "thumbnails.set", units: 1100 }]);
  } finally {
    await close();
  }
});

it("rejects Instagram and discards a late boundary without switching to B", async () => {
  const { db, clock, rt, close } = await setup();
  try {
    const acts = createVariantActivities(rt);
    const videoId = await reviewedVideo(db, clock, 4, "dry_run");
    await rt.publisher.schedule(videoId);
    await db.query(
      "UPDATE publications SET status='confirmed',platform_post_id='post',published_at=$2 WHERE video_id=$1",
      [videoId, clock.now()],
    );
    const plan: VariantPlan = {
      ...scope,
      videoId,
      series: "cover",
      platform: "youtube",
      kind: "cover",
      variants: ["a.jpg", "b.jpg"],
      minutes: 60,
      operatorApproved: true,
    };
    expect(
      await acts.register({ ...plan, kind: "title", variants: ["Tech 0", "Outside"] }),
    ).toBeNull();
    expect(
      await acts.register({ ...plan, kind: "title", variants: ["Tech 0", "Tech 1"] }),
    ).toBeNull();
    expect(await acts.register({ ...plan, variants: ["a.jpg", "outside.jpg"] })).toBeNull();
    // @ts-expect-error The activity also validates JSON coming across the workflow boundary.
    expect(await acts.register({ ...plan, platform: "instagram" })).toBeNull();
    const test = await acts.register(plan);
    await acts.advance(test!);
    clock.advance(2 * HOUR);
    expect(await acts.advance(test!)).toEqual({ status: "stopped", reason: "missed window" });
    expect(rt.publisher.fake!.youtube.changes).toHaveLength(1);
    const changed = await acts.register({ ...plan, series: "tampered" });
    expect(changed).toBeTruthy();
    await db.query("UPDATE variant_tests SET variants=$2::jsonb WHERE id=$1", [
      changed,
      JSON.stringify(["a.jpg", "outside.jpg"]),
    ]);
    expect(await acts.advance(changed!)).toEqual({ status: "stopped", reason: "review" });
    expect(rt.publisher.fake!.youtube.changes).toHaveLength(1);
  } finally {
    await close();
  }
});

it("keeps results copy free of reach promises", async () => {
  const promise =
    /guarantee|promis(?:e|ing)(?![<.])|(?:will|expect(?:ed)?|at least|minimum|projected|predicted|up to)[^\n]{0,50}\b(?:views?|reach|impressions?)\b|\d+[km]?\+? views?\b/i;
  for (const file of [
    "../../../../apps/cli/src/commands/results.ts",
    "./activities.ts",
    "./orchestration.ts",
    "../../../publisher/src/variants.ts",
    "../../../db/src/results.ts",
    "../../../publisher/src/scheduler.ts",
  ]) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    expect(source.replace(/^\s*(?:\/\/|\*).*$/gm, "")).not.toMatch(promise);
  }
});
