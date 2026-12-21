import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ManualClock } from "@studio/core";
import {
  DEMO_BRAND_ID,
  addBrand,
  applyVideoEvent,
  createVideo,
  ensureAccount,
  getBrandBySlug,
  listOpenAlerts,
  raiseAlert,
  saveArtifact,
  saveReview,
  type Db,
} from "../src";
import { createTestDb, createVideoAt, PASSING_SCORES } from "../src/testing";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let db: Db;
let brainDir: string;
const clock = new ManualClock("2026-12-21T00:00:00Z");

beforeAll(async () => {
  db = await createTestDb();
  brainDir = await mkdtemp(join(tmpdir(), "db-verify4-brain-"));
});
beforeEach(async () => {
  await db.exec(
    "TRUNCATE videos, accounts, quota_ledger, alerts, lessons, learning_experiments, media_owners CASCADE",
  );
  await db.query("DELETE FROM brands WHERE id <> $1", [DEMO_BRAND_ID]);
});
afterAll(async () => {
  await db.close();
  await rm(brainDir, { recursive: true, force: true });
});

describe("verify4 db: alert redaction, experiment modes, and gate binding (0020)", () => {
  // BUG: raiseAlert() (packages/db/src/alerts.ts:70-89) writes alert.message and alert.payload
  // straight to Postgres without calling redact(), leaving callers like research/activities.ts:491
  // and publisher/src/service.ts:69 responsible for redacting secrets themselves.
  it.fails("redacts tokens in alert message and payload before storing in alerts", async () => {
    await raiseAlert(db, {
      level: "warning",
      kind: "audit_test",
      message: "Authorization: Bearer secretTestToken1234567890",
      payload: { detail: "token=ya29.abcdefghij1234567890" },
      at: clock.now(),
    });
    const alerts = await listOpenAlerts(db);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.message).not.toContain("secretTestToken1234567890");
    expect(JSON.stringify(alerts[0]!.payload)).not.toContain("ya29.abcdefghij1234567890");
  });

  it("allows one open dry_run and one open live learning experiment for the same brand (0013)", async () => {
    const arms = JSON.stringify([
      { label: "a", videos: [] },
      { label: "b", videos: [] },
    ]);
    await db.query(
      `INSERT INTO learning_experiments(brand_id, mode, platform, variable, metric, arms, started_at)
       VALUES ($1, 'dry_run', 'youtube', 'hook_style', 'views', $2::jsonb, $3)`,
      [DEMO_BRAND_ID, arms, clock.now()],
    );
    await expect(
      db.query(
        `INSERT INTO learning_experiments(brand_id, mode, platform, variable, metric, arms, started_at)
         VALUES ($1, 'live', 'youtube', 'hook_style', 'views', $2::jsonb, $3)`,
        [DEMO_BRAND_ID, arms, clock.now()],
      ),
    ).resolves.toBeDefined();
  });

  it("rejects live reviewer identity spoofing and cross-brand media digests in 0020 triggers", async () => {
    const videoA = await createVideoAt(db, "packaged", { brandId: DEMO_BRAND_ID });
    const { artifact: pkgA } = await saveArtifact(db, {
      videoId: videoA,
      kind: "package",
      createdBy: "packager",
      content: { title: "A" },
    });
    await expect(
      saveReview(db, {
        videoId: videoA,
        attempt: 1,
        packageArtifactId: pkgA.id,
        scores: PASSING_SCORES,
        verdict: "pass",
        summary: "spoof",
        reviewer: "operator",
        reviewerKind: "live",
        mode: "live",
        at: clock.now(),
      }),
    ).rejects.toThrow(/live_reviewer_identity/);

    await expect(
      saveReview(db, {
        videoId: videoA,
        attempt: 1,
        packageArtifactId: pkgA.id,
        scores: PASSING_SCORES,
        verdict: "pass",
        summary: "spoof",
        reviewer: "fixture",
        reviewerKind: "live",
        mode: "live",
        at: clock.now(),
      }),
    ).rejects.toThrow(/live_reviewer_identity/);

    await saveReview(db, {
      videoId: videoA,
      attempt: 1,
      packageArtifactId: pkgA.id,
      scores: PASSING_SCORES,
      verdict: "pass",
      summary: "ok",
      reviewer: "claude-opus-5-5",
      reviewerKind: "live",
      mode: "live",
      at: clock.now(),
    });
    await applyVideoEvent(
      db,
      videoA,
      { type: "review_recorded" },
      { actor: "reviewer", at: clock.now() },
    );
    await applyVideoEvent(
      db,
      videoA,
      { type: "review_passed" },
      { actor: "reviewer", mode: "live", at: clock.now() },
    );

    const demoProfile = (await getBrandBySlug(db, "demo"))!.profile;
    const brandBSlug = await addBrand(
      db,
      {
        slug: "second-brand",
        name: "Second Brand",
        language: "en",
        styles: ["news-in-24-hours"],
        profile: demoProfile,
      },
      brainDir,
    );
    const brandB = (
      await db.query<{ id: string }>("SELECT id FROM brands WHERE slug=$1", [brandBSlug])
    ).rows[0]!.id;
    const digest = "d".repeat(64);
    await db.query("INSERT INTO media_owners(digest, brand_id) VALUES ($1, $2)", [digest, brandB]);
    const accountA = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "live");
    await expect(
      db.query(
        `INSERT INTO publications(video_id, account_id, platform, idempotency_key, slot_at, weekday, slot_kind, style_version, mode, package_id, render_id, media_digest)
         VALUES ($1, $2, 'youtube', $3, $4, 1, 'slot', 'v1', 'live', $5, $5, $6)`,
        [videoA, accountA.id, videoA + ":youtube", clock.now(), pkgA.id, digest],
      ),
    ).rejects.toThrow(/media owner must match video brand/);

    // Verify a freshly created video with no review cannot be promoted to reviewed or scheduled.
    const bare = await createVideo(
      db,
      { brandId: DEMO_BRAND_ID, topic: "Unreviewed" },
      { actor: "test", at: clock.now() },
    );
    await expect(
      applyVideoEvent(
        db,
        bare.videoId,
        { type: "slot_assigned" },
        { actor: "scheduler", at: clock.now() },
      ),
    ).rejects.toThrow();
  });
});
