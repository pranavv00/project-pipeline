import { DAY } from "@studio/core";
import { expect, it } from "vitest";
import { DEMO_BRAND_ID, duePosts, ensureAccount, metricVerdicts, saveMetric } from "../src";
import { createTestDb, createVideoAt } from "../src/testing";

it("keeps first capture and separates medians by checkpoint, platform and mode", async () => {
  const db = await createTestDb();
  try {
    const scope = { brandId: DEMO_BRAND_ID, mode: "dry_run" } as const;
    const now = new Date("2026-12-21T00:00:00Z");
    for (const n of [1, 2, 3, 99]) {
      const platform = n === 99 ? "instagram" : "youtube";
      const a = await ensureAccount(db, scope.brandId, platform, scope.mode);
      const id = await createVideoAt(db, "scheduled");
      await db.query(
        `INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,status,published_at,platform_post_id)
        VALUES ($1,$2,$3,$4,$5,'confirmed',$5,$6)`,
        [id, a.id, platform, id, new Date(+now - DAY - 1000 * n), String(n)],
      );
    }
    for (const post of await duePosts(db, scope, now)) {
      expect(await saveMetric(db, scope, post, { likes: Number(post.postId) }, now)).toBe("stored");
      expect(await saveMetric(db, scope, post, { likes: 500 }, now)).toBe("skipped");
    }
    const results = await metricVerdicts(db, scope, "24h");
    expect(results.map((r) => r.verdict.likes)).toEqual(["equal", "above", "equal", "below"]);
    expect(results[1]!.baseline.likes).toBe(2);
    expect(await metricVerdicts(db, scope, "72h")).toEqual([]);
    expect(await metricVerdicts(db, { ...scope, mode: "live" }, "24h")).toEqual([]);
  } finally {
    await db.close();
  }
});
