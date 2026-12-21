import { expect, it } from "vitest";
import { ManualClock } from "@studio/core";
import { DEMO_BRAND_ID, ensureAccount } from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { createRuntime } from "@studio/workflows";
import { resultsCommand } from "./results";

it("prints the active mode, missing multiple and observed rate, and saves the slot opt-out", async () => {
  const db = await createTestDb();
  try {
    const clock = new ManualClock("2026-12-02T00:00Z");
    const rt = await createRuntime({ PUBLISH_MODE: "dry_run" }, { db, clock });
    const account = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "dry_run");
    const video = await createVideoAt(db, "scheduled", { topic: "Demo story" });
    await db.query(
      `
      WITH post AS (
        INSERT INTO publications(video_id,account_id,platform,idempotency_key,status,slot_at,published_at)
        VALUES($1,$2,'youtube','demo','confirmed','2026-12-01T00:00Z','2026-12-01T00:00Z') RETURNING id
      ) INSERT INTO metrics(publication_id,checkpoint,captured_at,stats)
        SELECT id,'24h',$3,'{"views":48}' FROM post`,
      [video, account.id, clock.now()],
    );
    const lines: string[] = [];
    expect(
      await resultsCommand.run({
        rt,
        args: [],
        values: { brand: "demo", slots: "off" },
        out: (line) => lines.push(line),
        fail: () => 1,
      }),
    ).toBe(0);
    expect(lines).toEqual([
      "Posting time advice off",
      "Tech in 24 · dry_run",
      "Title\tPlatform\tAge\tViews\tViews per hour\tMultiple",
      "Demo story\tyoutube\t24.0h\t48\t2.00\t—",
    ]);
    expect(
      (await db.query("SELECT use_result_slots FROM brands WHERE id=$1", [DEMO_BRAND_ID])).rows[0]
        ?.use_result_slots,
    ).toBe(false);
  } finally {
    await db.close();
  }
});
