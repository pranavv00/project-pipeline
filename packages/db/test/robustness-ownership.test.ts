// https://vitest.dev/api/test
import { afterAll, beforeAll, expect, it } from "vitest";
import type { BrandId } from "@studio/core";
import { DEMO_BRAND_ID, ensureAccount, type Db } from "../src";
import { createTestDb, createVideoAt } from "../src/testing";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());
it.each(["youtube", "instagram"] as const)(
  "rejects a second brand's %s channel on insert and reassignment",
  async (platform) => {
    const id = await createVideoAt(db, "reviewed");
    const other = (
      await db.query<{ id: BrandId }>(
        `INSERT INTO brands(slug,name,language,profile)
 SELECT $1,'Twin',language,profile FROM brands WHERE id=$2 RETURNING id`,
        ["other-" + platform, DEMO_BRAND_ID],
      )
    ).rows[0]!;
    const foreign = await ensureAccount(db, other.id, platform, "dry_run");
    const own = await ensureAccount(db, DEMO_BRAND_ID, platform, "dry_run");
    const insert = (account: string, key: string) =>
      db.query(
        `INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at)
 VALUES ($1,$2,$3,$4,'2026-12-21T08:00:00Z')`,
        [id, account, platform, key],
      );
    await expect(insert(foreign.id, "wrong")).rejects.toThrow(/does not own video/);
    await insert(own.id, id + ":" + platform);
    await expect(insert(foreign.id, "other")).rejects.toThrow(/unique/);
    await expect(
      db.query("UPDATE publications SET account_id=$1 WHERE video_id=$2", [foreign.id, id]),
    ).rejects.toThrow(/immutable/);
    expect(
      (await db.query("SELECT account_id FROM publications WHERE video_id=$1", [id])).rows,
    ).toEqual([{ account_id: own.id }]);
  },
);

// The SQL constraint trusts evidence_count even when the evidence repeats one ID.
it.fails("rejects a lesson whose ten claimed observations repeat a single video", async () => {
  const id = await createVideoAt(db, "candidate");
  await expect(
    db.query(
      "INSERT INTO lessons(brand_id,statement,evidence,evidence_count) VALUES ($1,'Unsupported',$2::jsonb,10)",
      [DEMO_BRAND_ID, JSON.stringify({ videoIds: Array(10).fill(id) })],
    ),
  ).rejects.toThrow(/evidence/);
});
