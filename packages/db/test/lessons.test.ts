import { DAY, type VideoId } from "@studio/core";
import { expect, it } from "vitest";
import {
  DEMO_BRAND_ID,
  acceptLesson,
  applyVideoEvent,
  ensureAccount,
  learnedLessons,
  observations,
  performanceTrends,
  type LessonClaim,
} from "../src";
import { createTestDb, createVideoAt } from "../src/testing";

it("checks distinct, measured, brand-owned evidence and rejects a contrary statement", async () => {
  const db = await createTestDb();
  try {
    const scope = { brandId: DEMO_BRAND_ID, mode: "live" } as const;
    const account = await ensureAccount(db, scope.brandId, "youtube", "live");
    const videoIds: VideoId[] = [];
    const at = new Date("2026-12-21T00:00:00Z");
    for (let n = 0; n < 10; n++) {
      const id = await createVideoAt(db, "scheduled");
      videoIds.push(id);
      const published = new Date(+at - (17 - n) * DAY);
      await db.query(
        `WITH p AS (INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,status,mode,published_at)
        VALUES ($1,$2,'youtube',$3,$4,'confirmed','live',$4) RETURNING id)
        INSERT INTO metrics(publication_id,checkpoint,captured_at,stats) SELECT id,'7d',$5,$6::jsonb FROM p`,
        [
          id,
          account.id,
          id,
          published,
          new Date(+published + 7 * DAY),
          JSON.stringify({ views: n }),
        ],
      );
      await applyVideoEvent(db, id, { type: "publish_confirmed" }, { actor: "test" });
      await applyVideoEvent(db, id, { type: "metrics_collected" }, { actor: "test" });
    }
    const claim: LessonClaim = {
      platform: "youtube",
      metric: "views",
      direction: "grew",
      videoIds,
    };
    const accept = (c: LessonClaim) => acceptLesson(db, scope, c, at);
    expect(await accept({ ...claim, videoIds: videoIds.slice(1) })).toMatchObject({
      ok: false,
      reason: "insufficient",
    });
    expect(
      await accept({ ...claim, videoIds: [videoIds[1]!, ...videoIds.slice(1)] }),
    ).toMatchObject({ ok: false });
    expect(await accept({ ...claim, direction: "dropped" })).toMatchObject({
      ok: false,
      reason: "unsupported",
    });
    expect(await acceptLesson(db, { ...scope, mode: "dry_run" }, claim, at)).toMatchObject({
      ok: false,
    });
    const rows = await observations(db, scope, "7d");
    expect(rows).toHaveLength(10);
    expect(performanceTrends(rows.slice(1))).toEqual([]);
    const trend = performanceTrends(rows)[0]!;
    expect(trend.videoIds).toHaveLength(10);
    // Require the trigger's own error, before the separate evidence_count CHECK.
    await expect(
      db.query(
        `INSERT INTO lessons(brand_id,mode,statement,evidence,evidence_count,status,note_path)
       VALUES ($1,'live','Claim',$2::jsonb,9,'active','demo/x.md')`,
        [scope.brandId, JSON.stringify({ platform: "youtube", videoIds: videoIds.slice(1) })],
      ),
    ).rejects.toThrow(/ten distinct measured videos/);
    const contradicted = { ...trend, statement: "Views fell" };
    expect(await accept(contradicted)).toMatchObject({
      ok: false,
    });
    expect(await accept(claim)).toMatchObject({ ok: true });
    await accept(claim);
    const saved = await learnedLessons(db, scope);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.statement).toContain("from 2 to 7");
  } finally {
    await db.close();
  }
});
