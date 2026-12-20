import { randomUUID } from "node:crypto";
import { BrandId, HOUR, type ReviewScores, type SourceItem, type VideoId } from "@studio/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyVideoEvent,
  DEMO_BRAND_ID,
  IllegalTransitionError,
  listCandidates,
  recordAgentRun,
  saveArtifact,
  saveReview,
  setCandidateVerdict,
  sumBrandAgentUsage,
  sumVideoAgentUsage,
  tryLockTopic,
  upsertCandidate,
  type Db,
} from "../src/index";
import { createTestDb, createVideoAt } from "../src/testing";

let db: Db;
let otherBrand: BrandId;
const now = new Date("2026-12-21T10:00:00Z");

const unit = (axis: number) => Array.from({ length: 1024 }, (_, i) => (i === axis ? 1 : 0));
const zeroVec = Array.from({ length: 1024 }, () => 0);

const ok = { score: 5, reason: "looks good" };
const goodScores: ReviewScores = {
  facts: ok,
  originality: ok,
  policy: ok,
  brand_fit: ok,
  quality: ok,
  sameness: ok,
};

const badScores: ReviewScores = {
  facts: { score: 1, reason: "unsupported claim" },
  originality: ok,
  policy: ok,
  brand_fit: ok,
  quality: ok,
  sameness: ok,
};

beforeAll(async () => {
  db = await createTestDb();
  otherBrand = BrandId.parse(
    (
      await db.query(
        "INSERT INTO brands (slug, name, language, profile) VALUES ('other-v2', 'Other', 'en', '{}'::jsonb) RETURNING id",
      )
    ).rows[0]!.id,
  );
});
afterAll(() => db.close());

async function addPackage(videoId: VideoId, version: number) {
  const { artifact } = await saveArtifact(db, {
    videoId,
    kind: "package",
    storageKey: `videos/${videoId}/package/v${version}.json`,
    createdBy: "packager",
  });
  return artifact.id;
}

describe("Part A re-check: DB review gate", () => {
  it("BUG: slot_assigned and publish_confirmed do not re-check that the newest package has a review", async () => {
    // Expected: replacing/adding package v2 after v1 was reviewed should block slot_assigned / publish_confirmed
    // until package v2 is reviewed (PROGRESS.md change #1b / fail closed).
    const videoId = await createVideoAt(db, "packaged");
    const pkg1 = await addPackage(videoId, 1);
    await saveReview(db, {
      videoId,
      attempt: 1,
      packageArtifactId: pkg1,
      scores: goodScores,
      verdict: "pass",
      summary: "All good.",
      reviewer: "reviewer-v1",
    });
    await applyVideoEvent(db, videoId, { type: "review_recorded" }, { actor: "reviewer" });
    await applyVideoEvent(db, videoId, { type: "review_passed" }, { actor: "reviewer" });

    // A new package v2 arrives with NO review stored for it.
    await addPackage(videoId, 2);

    await expect(
      applyVideoEvent(db, videoId, { type: "slot_assigned" }, { actor: "scheduler" }),
    ).rejects.toBeInstanceOf(IllegalTransitionError);
  });

  it("BUG: review_passed succeeds even when the only stored review for the current package has verdict=send_back", async () => {
    // Expected: review_passed should require a review with verdict='pass', not any review row (even min_score=1).
    const videoId = await createVideoAt(db, "packaged");
    const pkg1 = await addPackage(videoId, 1);
    await saveReview(db, {
      videoId,
      attempt: 1,
      packageArtifactId: pkg1,
      scores: badScores,
      verdict: "send_back",
      sendBackTo: "writer",
      summary: "Facts wrong.",
      reviewer: "reviewer-v1",
    });
    await applyVideoEvent(db, videoId, { type: "review_recorded" }, { actor: "reviewer" });
    await expect(
      applyVideoEvent(db, videoId, { type: "review_passed" }, { actor: "reviewer" }),
    ).rejects.toBeInstanceOf(IllegalTransitionError);
  });

  it("BUG: reviews.package_artifact_id can reference another video's artifact or a non-package artifact", async () => {
    // Expected: DB constraint should ensure package_artifact_id belongs to the same video_id and kind='package'.
    const videoA = await createVideoAt(db, "packaged");
    const videoB = await createVideoAt(db, "packaged");
    const pkgB = await addPackage(videoB, 1);

    await expect(
      saveReview(db, {
        videoId: videoA,
        attempt: 1,
        packageArtifactId: pkgB,
        scores: goodScores,
        verdict: "pass",
        summary: "Cross-video artifact!",
        reviewer: "reviewer-v1",
      }),
    ).rejects.toThrow();
  });

  it("BUG: publications_need_review trigger allows a publication when newest package has no review", async () => {
    // Expected: inserting a publication for a video whose current package has no review should fail.
    const videoId = await createVideoAt(db, "packaged");
    const pkg1 = await addPackage(videoId, 1);
    await saveReview(db, {
      videoId,
      attempt: 1,
      packageArtifactId: pkg1,
      scores: goodScores,
      verdict: "pass",
      summary: "ok",
      reviewer: "reviewer-v1",
    });
    await applyVideoEvent(db, videoId, { type: "review_recorded" }, { actor: "reviewer" });
    await applyVideoEvent(db, videoId, { type: "review_passed" }, { actor: "reviewer" });
    await addPackage(videoId, 2);

    const { rows } = await db.query<{ id: string }>(
      "INSERT INTO accounts (brand_id, platform, external_id, handle) VALUES ($1, 'youtube', $2, 'YT') RETURNING id",
      [DEMO_BRAND_ID, `yt-${randomUUID()}`],
    );
    await expect(
      db.query(
        `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at)
         VALUES ($1, $2, 'youtube', $3, now())`,
        [videoId, rows[0]!.id, `pub-${randomUUID()}`],
      ),
    ).rejects.toThrow();
  });

  it("blocks release from needs_human(packaged) to reviewed when no review exists, even after re-escalating", async () => {
    const videoId = await createVideoAt(db, "packaged");
    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "reviewer_unavailable" },
      { actor: "reviewer" },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "human_released", to: "packaged" },
      { actor: "operator" },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "sensitive_topic" },
      { actor: "system" },
    );
    await expect(
      applyVideoEvent(
        db,
        videoId,
        { type: "human_released", to: "reviewed" },
        { actor: "operator" },
      ),
    ).rejects.toBeInstanceOf(IllegalTransitionError);
  });
});

describe("Part B: candidates and topic locks", () => {
  it("ignores older observations and preserves prev_stats on duplicate timestamp", async () => {
    const item: SourceItem = {
      source: "rss",
      sourceItemId: `ts-order-${randomUUID()}`,
      url: "https://example.com/item",
      title: "Initial",
      stats: { views: 100 },
    };
    const t1 = new Date("2026-12-21T08:00:00Z");
    const t2 = new Date("2026-12-21T09:00:00Z");
    const t0 = new Date("2026-12-21T07:00:00Z");

    const first = await upsertCandidate(db, DEMO_BRAND_ID, item, t1);
    expect(first?.isNew).toBe(true);
    const second = await upsertCandidate(
      db,
      DEMO_BRAND_ID,
      { ...item, title: "Updated", stats: { views: 250 } },
      t2,
    );
    expect(second?.isNew).toBe(false);
    expect(second?.prevStats).toEqual({ views: 100 });

    // Same timestamp retry must preserve prevStats (not replace it with 250).
    const sameTs = await upsertCandidate(
      db,
      DEMO_BRAND_ID,
      { ...item, title: "Updated again", stats: { views: 260 } },
      t2,
    );
    expect(sameTs?.prevStats).toEqual({ views: 100 });

    // Older poll must return undefined and not overwrite title/views.
    const older = await upsertCandidate(
      db,
      DEMO_BRAND_ID,
      { ...item, title: "Stale", stats: { views: 1 } },
      t0,
    );
    expect(older).toBeUndefined();
    const stored = (await listCandidates(db, DEMO_BRAND_ID)).find(
      (r) => r.candidateId === first!.candidateId,
    );
    expect(stored?.item.title).toBe("Updated again");
  });

  it("BUG: setCandidateVerdict allows scout to overwrite an editor's rejection", async () => {
    // Expected: scout should only write verdicts when verdict='pending', never overwrite an editor ruling (approved OR rejected).
    const item: SourceItem = {
      source: "rss",
      sourceItemId: `editor-rej-${randomUUID()}`,
      url: "https://example.com/rej",
      title: "Rejected item",
      stats: {},
    };
    const t1 = new Date("2026-12-21T08:00:00Z");
    const t2 = new Date("2026-12-21T09:00:00Z");
    const created = (await upsertCandidate(db, DEMO_BRAND_ID, item, t1))!;
    await setCandidateVerdict(
      db,
      created.candidateId,
      "rejected",
      "banned by editor",
      "editor_in_chief",
      t1,
    );
    await upsertCandidate(db, DEMO_BRAND_ID, item, t2);
    await setCandidateVerdict(db, created.candidateId, "shortlisted", "scout re-ran", "scout", t2);
    const stored = (await listCandidates(db, DEMO_BRAND_ID)).find(
      (r) => r.candidateId === created.candidateId,
    );
    expect(stored?.verdict).toBe("rejected");
    expect(stored?.verdictBy).toBe("editor_in_chief");
  });

  it("topic lock enforces exact expiry boundary (1ms before still held, at expiry released) and rejects past expiry", async () => {
    const emb = unit(5);
    const exp = new Date(now.getTime() + HOUR);
    expect(
      await tryLockTopic(db, {
        brandId: DEMO_BRAND_ID,
        topicKey: "boundary-lock",
        embedding: emb,
        now,
        expiresAt: exp,
      }),
    ).toEqual({ acquired: true });

    // 1ms before expiry -> still held
    expect(
      await tryLockTopic(db, {
        brandId: otherBrand,
        topicKey: "boundary-lock-2",
        embedding: emb,
        now: new Date(exp.getTime() - 1),
        expiresAt: new Date(exp.getTime() + HOUR),
      }),
    ).toMatchObject({ acquired: false });

    // expiresAt <= now -> RangeError
    await expect(
      tryLockTopic(db, {
        brandId: otherBrand,
        topicKey: "bad-expiry",
        embedding: unit(6),
        now,
        expiresAt: now,
      }),
    ).rejects.toBeInstanceOf(RangeError);

    // At exact expiry -> released
    expect(
      await tryLockTopic(db, {
        brandId: otherBrand,
        topicKey: "boundary-lock-2",
        embedding: emb,
        now: exp,
        expiresAt: new Date(exp.getTime() + HOUR),
      }),
    ).toEqual({ acquired: true });
  });

  it("topic lock blocks near-duplicate embedding (distance <= 0.2) and allows distant (distance > 0.2)", async () => {
    const base = unit(10);
    // cosine similarity = 0.85 -> distance = 0.15 (<= 0.2)
    const near = unit(10).map((v, i) =>
      i === 10 ? 0.85 : i === 11 ? Math.sqrt(1 - 0.85 * 0.85) : v,
    );
    // cosine similarity = 0.7 -> distance = 0.3 (> 0.2)
    const far = unit(10).map((v, i) => (i === 10 ? 0.7 : i === 12 ? Math.sqrt(1 - 0.7 * 0.7) : v));

    const exp = new Date(now.getTime() + HOUR);
    expect(
      await tryLockTopic(db, {
        brandId: DEMO_BRAND_ID,
        topicKey: "near-far-base",
        embedding: base,
        now,
        expiresAt: exp,
      }),
    ).toEqual({ acquired: true });
    expect(
      await tryLockTopic(db, {
        brandId: otherBrand,
        topicKey: "near-different-key",
        embedding: near,
        now,
        expiresAt: exp,
      }),
    ).toMatchObject({ acquired: false });
    expect(
      await tryLockTopic(db, {
        brandId: otherBrand,
        topicKey: "far-different-key",
        embedding: far,
        now,
        expiresAt: exp,
      }),
    ).toEqual({ acquired: true });
  });

  it("topic lock with zero vector does not crash", async () => {
    // Cosine distance on a zero vector is NaN in pgvector; ensure it doesn't throw.
    const exp = new Date(now.getTime() + HOUR);
    const res = await tryLockTopic(db, {
      brandId: DEMO_BRAND_ID,
      topicKey: "zero-vec-lock",
      embedding: zeroVec,
      now,
      expiresAt: exp,
    });
    expect(res).toEqual({ acquired: true });
  });
});

describe("Part B: agent_runs usage sums and redaction", () => {
  it("sums video runs separately and brand day runs across both video and non-video rows", async () => {
    const v1 = await createVideoAt(db, "approved");
    const v2 = await createVideoAt(db, "approved");
    const dayStart = new Date("2026-09-10T00:00:00Z");
    const dayEnd = new Date("2026-09-11T00:00:00Z");

    await recordAgentRun(db, {
      role: "scout",
      brandId: DEMO_BRAND_ID,
      videoId: null,
      mode: "fixture",
      attempt: 1,
      status: "ok",
      inputTokens: 100,
      outputTokens: 50,
      costUsd: 0.01,
      durationMs: 500,
      startedAt: new Date("2026-09-10T01:00:00Z"),
    });
    await recordAgentRun(db, {
      role: "writer",
      brandId: DEMO_BRAND_ID,
      videoId: v1,
      mode: "fixture",
      attempt: 1,
      status: "ok",
      inputTokens: 200,
      outputTokens: 100,
      costUsd: 0.02,
      durationMs: 1200,
      startedAt: new Date("2026-09-10T23:59:59Z"),
    });
    // Next day, excluded from brand day sum
    await recordAgentRun(db, {
      role: "writer",
      brandId: DEMO_BRAND_ID,
      videoId: v2,
      mode: "fixture",
      attempt: 1,
      status: "ok",
      inputTokens: 999,
      outputTokens: 1,
      costUsd: 0.1,
      durationMs: 5000,
      startedAt: dayEnd,
    });

    expect(await sumVideoAgentUsage(db, v1)).toMatchObject({
      runs: 1,
      tokens: 300,
      durationMs: 1200,
    });
    expect(
      await sumBrandAgentUsage(db, DEMO_BRAND_ID, { from: dayStart, to: dayEnd }),
    ).toMatchObject({
      runs: 2,
      tokens: 450,
      durationMs: 1700,
    });
  });

  it("redacts nested secrets in Buffers, Error causes, JSON error strings, and URL params", async () => {
    const token = "GOCSPX-secretclientsecret1234";
    const err = new Error(`call failed {"access_token":"EAAGm0PX4ZCpsBAZCz99999999999"}`, {
      cause: new Error(`postgres://u:MyDbPass99@host/db?code=authcode999`),
    });
    await recordAgentRun(db, {
      role: "verify2_redact",
      brandId: DEMO_BRAND_ID,
      mode: "live",
      attempt: 1,
      status: "error",
      input: { raw: Buffer.from(`sk-ant-api03-secretsecretsecret12`), token },
      output: { hdr: "Basic bXlzZWNyZXQ6cGFzc3dvcmQ=" },
      error: `${err.message} ${(err.cause as Error).message}`,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      durationMs: 1,
      startedAt: new Date("2026-09-12T00:00:00Z"),
    });
    const { rows } = await db.query<{ input: unknown; output: unknown; error: string }>(
      "SELECT input, output, error FROM agent_runs WHERE role = 'verify2_redact'",
    );
    const dumped = JSON.stringify(rows[0]);
    for (const secret of [
      token,
      "EAAGm0PX4ZCpsBAZCz99999999999",
      "MyDbPass99",
      "authcode999",
      "sk-ant-api03-secretsecretsecret12",
      "bXlzZWNyZXQ6cGFzc3dvcmQ=",
    ]) {
      expect(dumped).not.toContain(secret);
    }
  });
});
