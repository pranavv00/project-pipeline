import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  applyVideoEvent,
  DEMO_BRAND_ID,
  ensureAccount,
  listPublications,
  MIGRATIONS_DIR,
  openEmbedded,
  seedDemo,
} from "@studio/db";
import { createVideoAt } from "@studio/db/testing";
import { decideVideo } from "../src/publishing/operator";

it("keeps a legacy unexplained hold through migration and whole-video release", async () => {
  const db = await openEmbedded();
  try {
    const migration = "0021_hold_reasons.sql";
    const sql = (file: string) => readFile(join(MIGRATIONS_DIR, file), "utf8");
    for (const file of (await readdir(MIGRATIONS_DIR)).sort())
      if (file.endsWith(".sql") && file < migration) await db.exec(await sql(file));
    await seedDemo(db);
    const id = await createVideoAt(db, "scheduled");
    for (const platform of ["youtube", "instagram"] as const) {
      const account = await ensureAccount(db, DEMO_BRAND_ID, platform, "dry_run");
      await db.query(
        `INSERT INTO publications(video_id, account_id, platform, idempotency_key, slot_at, status, status_reason)
         VALUES ($1,$2,$3,$4,now(),'held',$5)`,
        [id, account.id, platform, id + ":" + platform, platform === "youtube" ? null : "state"],
      );
    }
    await applyVideoEvent(
      db,
      id,
      { type: "escalated", reason: "stage_failed" },
      { actor: "publisher" },
    );
    await db.exec(await sql(migration));
    await decideVideo(db, id, { type: "release", to: "scheduled" }, new Date("2026-12-01"));
    const rows = await listPublications(db, id);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          platform: "youtube",
          status: "held",
          status_reason: "unexplained",
        }),
        expect.objectContaining({
          platform: "instagram",
          status: "scheduled",
          status_reason: null,
        }),
      ]),
    );
  } finally {
    await db.close();
  }
});
