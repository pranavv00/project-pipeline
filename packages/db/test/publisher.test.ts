import { beforeAll, afterAll, expect, it } from "vitest";
import { DAY } from "@studio/core";
import { createTestDb, createVideoAt } from "../src/testing";
import {
  DEMO_BRAND_ID,
  ensureAccount,
  getAccount,
  quotaUsed,
  recordSpend,
  setPublishingPaused,
  publishingPaused,
  type Db,
} from "../src";
let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());
it("the same video cannot be given to two of our channels", async () => {
  const id = await createVideoAt(db, "reviewed");
  const a = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "dry_run");
  expect((await getAccount(db, a.id)).platform).toBe("youtube");
  await db.exec(`INSERT INTO brands (name, slug, language, profile)
     SELECT name, 'other', language, profile
     FROM brands
     WHERE slug = 'demo'`);
  await db.exec(`INSERT INTO accounts (brand_id, platform)
     SELECT id, 'youtube'
     FROM brands
     WHERE slug = 'other'`);
  await expect(
    db.query(
      `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at)
       SELECT $1, id, 'youtube', 'wrong', now()
       FROM accounts
       WHERE id <> $2`,
      [id, a.id],
    ),
  ).rejects.toThrow(/own video/);
});
it("deduplicates spends, resets at Pacific midnight and counts a rolling Instagram day", async () => {
  const at = new Date("2026-07-10T06:59:00Z");
  for (const scope of ["youtube_project", "instagram_account"] as const) {
    const b = { scope, id: "demo" };
    for (let i = 0; i < 2; i++) await recordSpend(db, b, "post", "ref", 1, at);
    expect((await quotaUsed(db, b, at)).units).toBe(1);
    expect((await quotaUsed(db, b, new Date(+at + 60000))).units).toBe(
      scope === "youtube_project" ? 0 : 1,
    );
    expect((await quotaUsed(db, b, new Date(+at + DAY))).units).toBe(0);
  }
  await expect(db.exec("DELETE FROM quota_ledger")).rejects.toThrow(/append-only/);
});
it("holds publishing on a missing or malformed flag", async () => {
  await db.exec("DELETE FROM system_flags");
  expect(await publishingPaused(db)).toBe(true);
  await setPublishingPaused(db, false, new Date("2026-12-01"));
  expect(await publishingPaused(db)).toBe(false);
});
