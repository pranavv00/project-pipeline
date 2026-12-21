import { afterAll, beforeAll, expect, it } from "vitest";
import {
  DEMO_BRAND_ID,
  applyVideoEvent,
  listBrands,
  readChannels,
  readLiveStamp,
  readPaletteVideos,
  readShell,
  readTodaySlots,
  readVideoDetail,
  type Db,
} from "../src/index";
import { createTestDb, createVideoAt } from "../src/testing";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());

it("changes the live fingerprint when the board changes, and counts what needs the operator", async () => {
  const before = await readShell(db, "dry_run");
  expect(before.waiting).toBe(0);
  const id = await createVideoAt(db, "packaged", {
    brandId: DEMO_BRAND_ID,
    topic: "Held for a person",
  });
  await applyVideoEvent(
    db,
    id,
    { type: "escalated", reason: "awaiting_approval" },
    { actor: "test", detail: "Check it" },
  );
  const after = await readShell(db, "dry_run");
  expect(after.stamp).not.toBe(before.stamp);
  expect(after.waiting).toBe(1);
  expect((await readLiveStamp(db, "dry_run")).stamp).toBe(after.stamp);
});

it("reads one video's detail with its history newest first, and lists videos for search", async () => {
  const id = await createVideoAt(db, "scripted", { brandId: DEMO_BRAND_ID, topic: "Detail me" });
  const detail = await readVideoDetail(db, id, "dry_run");
  expect(detail?.video.topic).toBe("Detail me");
  expect(detail?.events[0]?.to_state).toBe("scripted");
  expect(detail?.publications).toEqual([]);
  expect(
    await readVideoDetail(db, "00000000-0000-4000-8000-000000000000", "dry_run"),
  ).toBeUndefined();
  const videos = await readPaletteVideos(db);
  expect(videos.some((v) => v.id === id && v.brand.length > 0)).toBe(true);
});

it("reads today's slots for every brand in one query, matching the per-brand channel read", async () => {
  const brands = await listBrands(db);
  const now = new Date();
  const key = (
    brand: string,
    platform: string,
    at: Date,
    status: string | null,
    account: string | null,
  ) => [brand, platform, at.toISOString(), status, account].join("|");
  const expected = (
    await Promise.all(
      brands.map(async (b) =>
        (await readChannels(db, b, "dry_run", now)).flatMap((c) =>
          c.slots.map((s) => key(b.id, s.platform, s.at, s.status, c.account?.status ?? null)),
        ),
      ),
    )
  ).flat();
  const rows = await readTodaySlots(db, brands, "dry_run", now);
  expect(rows.map((s) => key(s.brand_id, s.platform, s.at, s.status, s.account)).sort()).toEqual(
    expected.sort(),
  );
  expect(await readTodaySlots(db, [], "dry_run", now)).toEqual([]);
});

it("has the console's indexes", async () => {
  const { rows } = await db.query<{ indexname: string }>(
    "SELECT indexname FROM pg_indexes WHERE schemaname='public'",
  );
  const names = rows.map((r) => r.indexname);
  for (const name of [
    "videos_updated",
    "publications_mode_status",
    "metrics_publication_captured",
    "artifacts_video_kind_created",
  ])
    expect(names).toContain(name);
});
