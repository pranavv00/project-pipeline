// Third verification pass: DB guard coverage isolated from overlapping triggers.
// https://vitest.dev/api/
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { DAY, HOUR, type VideoId } from "@studio/core";
import { DEMO_BRAND_ID, applyVideoEvent, ensureAccount, type Db } from "../src";
import { createTestDb, createVideoAt } from "../src/testing";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  await db.exec("TRUNCATE videos, accounts, lessons CASCADE");
});
afterAll(() => db.close());

it("rejects direct SQL edits to cleared_package_id on a video row", async () => {
  const id = await createVideoAt(db, "packaged");
  const other = await db.query<{ id: string }>(
    "INSERT INTO artifacts(video_id, kind, version, content, created_by) VALUES ($1, 'package', 1, '{}'::jsonb, 't') RETURNING id",
    [id],
  );
  await expect(
    db.query("UPDATE videos SET cleared_package_id = $2 WHERE id = $1", [id, other.rows[0]!.id]),
  ).rejects.toThrow(/applyVideoEvent/);
});

it("enforces simulated_lessons_private independently of the 10-video evidence trigger", async () => {
  const first = Date.parse("2026-12-01T03:00:00Z");
  const ids: VideoId[] = [];
  const account = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "dry_run");
  for (let n = 0; n < 10; n++) {
    const id = await createVideoAt(db, "scheduled", { topic: "Sim " + n });
    ids.push(id);
    const at = new Date(first + n * DAY);
    const pub = await db.query<{ id: string }>(
      `INSERT INTO publications(video_id,account_id,platform,slot_at,published_at,status,platform_post_id,idempotency_key,style_version,mode)
       VALUES ($1,$2,'youtube',$3,$3,'confirmed',$4,$5,'news-v1','dry_run') RETURNING id`,
      [id, account.id, at, "p" + n, id + ":youtube"],
    );
    await db.query(
      "INSERT INTO metrics(publication_id,checkpoint,captured_at,stats) VALUES ($1,'7d',$2,$3::jsonb)",
      [pub.rows[0]!.id, new Date(+at + 168 * HOUR), JSON.stringify({ views: 100 + n })],
    );
    await applyVideoEvent(db, id, { type: "publish_confirmed" }, { actor: "test" });
    await applyVideoEvent(db, id, { type: "metrics_collected" }, { actor: "test" });
  }
  await expect(
    db.query(
      `INSERT INTO lessons(brand_id,mode,statement,evidence,evidence_count,status,note_path)
       VALUES ($1,'dry_run','Claim',$2::jsonb,10,'active','demo/x.md')`,
      [DEMO_BRAND_ID, JSON.stringify({ platform: "youtube", videoIds: ids })],
    ),
  ).rejects.toThrow(/simulated_lessons_private/);
});

it("refuses both rewriting and deleting review evidence", async () => {
  const id = await createVideoAt(db, "reviewed");
  await expect(
    db.query("UPDATE reviews SET verdict='pass' WHERE video_id=$1", [id]),
  ).rejects.toThrow(/append-only/);
  await expect(db.query("DELETE FROM reviews WHERE video_id=$1", [id])).rejects.toThrow(
    /append-only/,
  );
});
