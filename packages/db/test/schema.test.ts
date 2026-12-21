import { AutonomyMode, DEFAULT_AUTONOMY_MODE } from "@studio/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DEMO_BRAND_ID,
  getBrandBySlug,
  listBrandStyles,
  migrate,
  seedDemo,
  toVector,
  type Db,
} from "../src/index";
import { createTestDb, createVideoAt } from "../src/testing";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());

describe("migrations", () => {
  it("create every table in the data model", async () => {
    const { rows } = await db.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
    );
    const tables = new Set(rows.map((r) => r.table_name));
    for (const table of [
      "brands",
      "accounts",
      "styles",
      "candidates",
      "videos",
      "artifacts",
      "reviews",
      "publications",
      "metrics",
      "lessons",
      "quota_ledger",
      "agent_runs",
    ]) {
      expect(tables.has(table), table).toBe(true);
    }
  });

  it("apply once: a second run does nothing", async () => {
    expect(await migrate(db)).toEqual([]);
  });

  it("store and compare embeddings with pgvector", async () => {
    const near = Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));
    const far = Array.from({ length: 1024 }, (_, i) => (i === 1 ? 1 : 0));
    const { rows } = await db.query<{ same: number; different: number }>(
      "SELECT $1::vector <=> $1::vector AS same, $1::vector <=> $2::vector AS different",
      [toVector(near), toVector(far)],
    );
    expect(rows[0]!.same).toBeCloseTo(0);
    expect(rows[0]!.different).toBeCloseTo(1);
  });
});

describe("the demo seed", () => {
  it("creates one English brand on approve_all with its two styles", async () => {
    const brand = await getBrandBySlug(db, "demo");
    expect(brand).toMatchObject({ id: DEMO_BRAND_ID, language: "en", autonomyMode: "approve_all" });
    const styles = await listBrandStyles(db, DEMO_BRAND_ID);
    expect(styles.map((s) => s.name)).toEqual(["Explainer with charts", "News in 24 hours"]);
  });

  it("can run again without duplicating or resetting the operator's settings", async () => {
    await db.query(
      "UPDATE brands SET autonomy_mode = 'automatic', profile = profile || $2::jsonb WHERE id = $1",
      [DEMO_BRAND_ID, JSON.stringify({ tone: "Edited by operator" })],
    );
    await seedDemo(db);
    const brand = await getBrandBySlug(db, "demo");
    expect(brand?.autonomyMode).toBe("automatic");
    expect(brand?.profile.tone).toBe("Edited by operator");
    const { rows } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM brands WHERE slug = 'demo'",
    );
    expect(rows[0]!.n).toBe(1);
    await db.query("UPDATE brands SET autonomy_mode = $2 WHERE id = $1", [
      DEMO_BRAND_ID,
      DEFAULT_AUTONOMY_MODE,
    ]);
  });
});

describe("rules the schema enforces", () => {
  it("starts a new brand on approve_all", async () => {
    const { rows } = await db.query<{ autonomy_mode: string }>(
      `INSERT INTO brands (slug, name, language, profile) VALUES ('fresh', 'Fresh', 'hi', '{}'::jsonb)
       RETURNING autonomy_mode`,
    );
    expect(AutonomyMode.parse(rows[0]!.autonomy_mode)).toBe("approve_all");
  });

  it("allows one account per brand per platform", async () => {
    await db.query("INSERT INTO accounts (brand_id, platform) VALUES ($1, 'youtube')", [
      DEMO_BRAND_ID,
    ]);
    await expect(
      db.query("INSERT INTO accounts (brand_id, platform) VALUES ($1, 'youtube')", [DEMO_BRAND_ID]),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it("allows one publication per video per platform, and one video per slot", async () => {
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM accounts WHERE brand_id = $1 AND platform = 'youtube'",
      [DEMO_BRAND_ID],
    );
    const accountId = rows[0]!.id;
    const first = await createVideoAt(db, "reviewed");
    const second = await createVideoAt(db, "reviewed");
    const insert = (videoId: string, slot: string) =>
      db.query(
        `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at)
         VALUES ($1, $2, 'youtube', $3, $4::timestamptz)`,
        [videoId, accountId, `${videoId}:youtube`, slot],
      );

    await insert(first, "2026-12-22T13:00:00Z");
    // The same video cannot get a second YouTube publication.
    await expect(insert(first, "2026-12-23T13:00:00Z")).rejects.toThrow(/unique|duplicate/i);
    // Another video cannot take the slot the first one holds.
    await expect(insert(second, "2026-12-22T13:00:00Z")).rejects.toThrow(/unique|duplicate/i);
    await insert(second, "2026-12-23T13:00:00Z");
  });

  it("refuses a lesson with fewer than 10 videos of evidence", async () => {
    const insert = (count: number) =>
      db.query(
        `INSERT INTO lessons (brand_id, statement, evidence, evidence_count)
         VALUES ($1, 'Question hooks beat statement hooks', '{}'::jsonb, $2)`,
        [DEMO_BRAND_ID, count],
      );
    await expect(insert(9)).rejects.toThrow(/check/i);
    await expect(insert(10)).rejects.toThrow(/evidence/i);
  });

  it("keeps needs_human and its hold fields in step", async () => {
    // Even the state writer's own transaction cannot store a held video with no reason.
    await expect(
      db.transaction(async (tx) => {
        await tx.query("SELECT set_config('studio.state_writer', 'state-machine', true)");
        await tx.query(
          "INSERT INTO videos (brand_id, topic, state) VALUES ($1, 'x', 'needs_human')",
          [DEMO_BRAND_ID],
        );
      }),
    ).rejects.toThrow(/check/i);
  });
});
