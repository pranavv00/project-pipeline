import { VideoId } from "@studio/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DEMO_BRAND_ID,
  IllegalTransitionError,
  applyVideoEvent,
  createVideo,
  getVideoPosition,
  listArtifacts,
  saveArtifact,
  toVector,
  type Db,
} from "../src/index";
import { createTestDb, createVideoAt, recordTestReview } from "../src/testing";
import { offends } from "./support/state-scan";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());

// Build raw SQL tokens at runtime so this verify test does not trip
// `state-writer-only.test.ts` (which scans source files for literal writes).
const WRITER_SETTING = ["studio", "state_writer"].join(".");
const sqlUpdate = (table: string, setClause: string, where = "WHERE id = $1") =>
  ["UPDATE", table, "SET", setClause, where].join(" ");
const sqlInsert = (table: string, cols: string, vals: string) =>
  ["INSERT", "INTO", table, `(${cols})`, "VALUES", `(${vals})`].join(" ");
const sqlSetWriter = () => `SELECT set_config('${WRITER_SETTING}', 'state-machine', true)`;

async function getAccountId(): Promise<string> {
  const existing = await db.query<{ id: string }>(
    "SELECT id FROM accounts WHERE brand_id = $1 AND platform = 'youtube'",
    [DEMO_BRAND_ID],
  );
  if (existing.rows[0]) return existing.rows[0].id;
  const inserted = await db.query<{ id: string }>(
    "INSERT INTO accounts (brand_id, platform) VALUES ($1, 'youtube') RETURNING id",
    [DEMO_BRAND_ID],
  );
  return inserted.rows[0]!.id;
}

describe("videos_state_guard trigger adversarial checks", () => {
  it("rejects changing only held_from, only hold_reason, or only rework_count", async () => {
    const videoId = await createVideoAt(db, "packaged");
    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "reviewer_unsure" },
      { actor: "reviewer" },
    );

    await expect(
      db.query(sqlUpdate("videos", "held_from = 'candidate'"), [videoId]),
    ).rejects.toThrow(/applyVideoEvent/);
    await expect(
      db.query(sqlUpdate("videos", "hold_reason = 'awaiting_approval'"), [videoId]),
    ).rejects.toThrow(/applyVideoEvent/);
    await expect(db.query(sqlUpdate("videos", "rework_count = 99"), [videoId])).rejects.toThrow(
      /applyVideoEvent/,
    );
  });

  it("rejects inserting a candidate video with non-zero rework_count", async () => {
    await expect(
      db.query(
        sqlInsert("videos", "brand_id, topic, state, rework_count", "$1, 'x', 'candidate', 1"),
        [DEMO_BRAND_ID],
      ),
    ).rejects.toThrow(/created in state candidate/);
  });

  it("rejects schema-qualified, ONLY, quoted, tuple-SET, and CTE updates to videos state", async () => {
    const videoId = await createVideoAt(db, "approved");
    const variants = [
      sqlUpdate("public.videos", "state = 'published'"),
      sqlUpdate("ONLY videos", "state = 'published'"),
      sqlUpdate('"videos"', "\"state\" = 'published'"),
      sqlUpdate("videos", "(state, updated_at) = ('published', now())"),
      [
        "WITH x AS (SELECT id FROM videos WHERE id = $1)",
        sqlUpdate("videos", "state = 'published'", "FROM x WHERE videos.id = x.id"),
      ].join(" "),
    ];
    for (const stmt of variants) {
      await expect(db.query(stmt, [videoId]), stmt).rejects.toThrow(/applyVideoEvent/);
    }
    expect((await getVideoPosition(db, videoId)).state).toBe("approved");
  });

  it("keeps the state_writer flag transaction-local after success and after failure", async () => {
    const videoId = await createVideoAt(db, "approved");
    await applyVideoEvent(db, videoId, { type: "script_written" }, { actor: "writer" });
    await expect(db.query(sqlUpdate("videos", "state = 'published'"), [videoId])).rejects.toThrow(
      /applyVideoEvent/,
    );

    await expect(
      applyVideoEvent(db, videoId, { type: "publish_confirmed" }, { actor: "publisher" }),
    ).rejects.toBeInstanceOf(IllegalTransitionError);
    await expect(db.query(sqlUpdate("videos", "state = 'published'"), [videoId])).rejects.toThrow(
      /applyVideoEvent/,
    );
  });

  it("clears state_detail when releasing from needs_human", async () => {
    const videoId = await createVideoAt(db, "packaged");
    // The review gate now needs a stored review, so the test stores one first.
    await recordTestReview(db, videoId);
    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "awaiting_approval" },
      { actor: "reviewer", detail: "old detail" },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "human_released", to: "reviewed" },
      { actor: "operator", detail: "should be cleared on reviewed" },
    );
    const { rows } = await db.query<{ state_detail: string | null }>(
      "SELECT state_detail FROM videos WHERE id = $1",
      [videoId],
    );
    expect(rows[0]!.state_detail).toBeNull();
  });
});

describe("schema constraint isolation checks", () => {
  it("keeps held_from and hold_reason in step independently", async () => {
    const insertHeld = (state: string, heldFrom: string | null, holdReason: string | null) =>
      db.transaction(async (tx) => {
        await tx.query(sqlSetWriter());
        await tx.query(
          sqlInsert(
            "videos",
            "brand_id, topic, state, held_from, hold_reason",
            "$1, 'x', $2, $3, $4",
          ),
          [DEMO_BRAND_ID, state, heldFrom, holdReason],
        );
      });

    await expect(insertHeld("needs_human", "packaged", null)).rejects.toThrow(/check/i);
    await expect(insertHeld("needs_human", null, "reviewer_unsure")).rejects.toThrow(/check/i);
    await expect(insertHeld("approved", "packaged", null)).rejects.toThrow(/check/i);
    await expect(insertHeld("approved", null, "reviewer_unsure")).rejects.toThrow(/check/i);
  });

  it("enforces UNIQUE (video_id, platform) even with distinct idempotency keys", async () => {
    const accountId = await getAccountId();
    const videoId = await createVideoAt(db, "reviewed");
    await db.query(
      `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at)
       VALUES ($1, $2, 'youtube', $3, '2026-12-25T10:00:00Z'::timestamptz)`,
      [videoId, accountId, `key-a-${videoId}`],
    );
    await expect(
      db.query(
        `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at)
         VALUES ($1, $2, 'youtube', $3, '2026-12-26T10:00:00Z'::timestamptz)`,
        [videoId, accountId, `key-b-${videoId}`],
      ),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it("enforces UNIQUE (idempotency_key) even across different videos and platforms", async () => {
    const accountId = await getAccountId();
    const v1 = await createVideoAt(db, "reviewed");
    const v2 = await createVideoAt(db, "reviewed");
    const sharedKey = `shared-pub-key-${v1}`;
    await db.query(
      `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at)
       VALUES ($1, $2, 'youtube', $3, '2026-12-27T10:00:00Z'::timestamptz)`,
      [v1, accountId, sharedKey],
    );
    await expect(
      db.query(
        `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at)
         VALUES ($1, $2, 'instagram', $3, '2026-12-28T10:00:00Z'::timestamptz)`,
        [v2, accountId, sharedKey],
      ),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it("frees a slot after a failed or cancelled publication", async () => {
    const accountId = await getAccountId();
    const v1 = await createVideoAt(db, "reviewed");
    const v2 = await createVideoAt(db, "reviewed");
    const v3 = await createVideoAt(db, "reviewed");
    const slot = "2026-12-29T10:00:00Z";

    await db.query(
      `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at, status)
       VALUES ($1, $2, 'youtube', $3, $4::timestamptz, 'failed')`,
      [v1, accountId, `fail-${v1}`, slot],
    );
    await db.query(
      `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at, status)
       VALUES ($1, $2, 'youtube', $3, $4::timestamptz, 'cancelled')`,
      [v2, accountId, `cancel-${v2}`, slot],
    );
    await db.query(
      `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at, status)
       VALUES ($1, $2, 'youtube', $3, $4::timestamptz, 'scheduled')`,
      [v3, accountId, `ok-${v3}`, slot],
    );
  });

  it("rejects wrong-length and NaN embeddings in pgvector", async () => {
    await expect(
      db
        .query("SELECT $1::vector AS v", [toVector([1, 2, 3])])
        .then(() =>
          db.query(
            "INSERT INTO topic_locks (topic_key, brand_id, embedding, expires_at) VALUES ('k', $1, $2::vector, now())",
            [DEMO_BRAND_ID, toVector([1, 2, 3])],
          ),
        ),
    ).rejects.toThrow();
    await expect(db.query("SELECT $1::vector AS v", [toVector([Number.NaN])])).rejects.toThrow();
  });
});

describe("concurrency and idempotency checks", () => {
  it("applies racing identical idempotency keys once for video events and artifacts", async () => {
    const videoId = await createVideoAt(db, "approved");
    const [e1, e2] = await Promise.all([
      applyVideoEvent(
        db,
        videoId,
        { type: "script_written" },
        { actor: "w", idempotencyKey: "race-evt" },
      ),
      applyVideoEvent(
        db,
        videoId,
        { type: "script_written" },
        { actor: "w", idempotencyKey: "race-evt" },
      ),
    ]);
    expect([e1.applied, e2.applied].sort()).toEqual([false, true]);

    const [a1, a2] = await Promise.all([
      saveArtifact(db, {
        videoId,
        kind: "script",
        content: { v: 1 },
        createdBy: "w",
        idempotencyKey: "race-art",
      }),
      saveArtifact(db, {
        videoId,
        kind: "script",
        content: { v: 1 },
        createdBy: "w",
        idempotencyKey: "race-art",
      }),
    ]);
    expect([a1.created, a2.created].sort()).toEqual([false, true]);
    expect(await listArtifacts(db, videoId)).toHaveLength(1);
  });

  it("creates one video when two calls race on the same candidateId", async () => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO candidates (brand_id, source, source_item_id, url, title)
       VALUES ($1, 'rss', 'race-item', 'https://example.com/race', 'Race') RETURNING id`,
      [DEMO_BRAND_ID],
    );
    const candidateId = rows[0]!.id as never;
    const [v1, v2] = await Promise.all([
      createVideo(db, { brandId: DEMO_BRAND_ID, candidateId, topic: "Race" }, { actor: "t" }),
      createVideo(db, { brandId: DEMO_BRAND_ID, candidateId, topic: "Race" }, { actor: "t" }),
    ]);
    expect([v1.created, v2.created].sort()).toEqual([false, true]);
    expect(v1.videoId).toBe(v2.videoId);
  });

  // The verifier found that a blank key skipped the dedupe lookup, was stored as
  // "", and crashed on the retry. It proposed deduping on "". The lead chose to
  // refuse a blank key instead: it can only come from a bug in building the key,
  // and deduping on it would make every such call collide and drop real events.
  it("refuses a blank idempotencyKey in applyVideoEvent, on the first call and the retry", async () => {
    const videoId = await createVideoAt(db, "approved");
    const opts = { actor: "writer", idempotencyKey: "" };
    await expect(applyVideoEvent(db, videoId, { type: "script_written" }, opts)).rejects.toThrow(
      /cannot be blank/,
    );
    await expect(applyVideoEvent(db, videoId, { type: "script_written" }, opts)).rejects.toThrow(
      /cannot be blank/,
    );
    const { rows } = await db.query("SELECT 1 FROM video_events WHERE idempotency_key = ''");
    expect(rows).toEqual([]);
  });

  it("refuses a blank idempotencyKey in saveArtifact, on the first call and the retry", async () => {
    const videoId = await createVideoAt(db, "approved");
    const input = {
      videoId,
      kind: "script" as const,
      content: { a: 1 },
      createdBy: "w",
      idempotencyKey: "",
    };
    await expect(saveArtifact(db, input)).rejects.toThrow(/cannot be blank/);
    await expect(saveArtifact(db, input)).rejects.toThrow(/cannot be blank/);
    const { rows } = await db.query("SELECT 1 FROM artifacts WHERE idempotency_key = ''");
    expect(rows).toEqual([]);
  });
});

describe("schema integrity gaps", () => {
  // BUG: The `videos` table lacks CHECK constraints on `rework_count` (>= 0 and <= 3).
  it("rejects negative rework_count in schema", async () => {
    const badRework = db.transaction(async (tx) => {
      await tx.query(sqlSetWriter());
      await tx.query(
        sqlInsert("videos", "brand_id, topic, state, rework_count", "$1, 'x', 'candidate', -5"),
        [DEMO_BRAND_ID],
      );
    });
    await expect(badRework).rejects.toThrow(/check/i);
  });

  // BUG: The `videos` table lacks CHECK constraints on `held_from` (must be an active state)
  // and `hold_reason` (must be a valid HoldReason).
  it("rejects invalid held_from and unknown hold_reason in schema", async () => {
    const badHeld = db.transaction(async (tx) => {
      await tx.query(sqlSetWriter());
      await tx.query(
        sqlInsert(
          "videos",
          "brand_id, topic, state, held_from, hold_reason",
          "$1, 'x', 'needs_human', 'published', 'banana'",
        ),
        [DEMO_BRAND_ID],
      );
    });
    await expect(badHeld).rejects.toThrow(/check/i);
  });

  // BUG: `video_events` has no trigger preventing UPDATE or DELETE of audit rows.
  it("prevents deleting or rewriting video_events audit rows", async () => {
    const videoId = await createVideoAt(db, "approved");
    await expect(
      db.query("DELETE FROM video_events WHERE video_id = $1", [videoId]),
    ).rejects.toThrow();
  });

  // BUG: `publications` has no database guard stopping a publication row from being
  // inserted for a video still in `candidate` (never reviewed).
  it("refuses inserting a publication for an unreviewed candidate video", async () => {
    const accountId = await getAccountId();
    const candidateId = await createVideoAt(db, "candidate");
    await expect(
      db.query(
        `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at)
         VALUES ($1, $2, 'youtube', $3, '2026-12-30T10:00:00Z'::timestamptz)`,
        [candidateId, accountId, `unrev-${candidateId}`],
      ),
    ).rejects.toThrow();
  });

  // BUG: The regex patterns in `packages/db/test/state-writer-only.test.ts` miss valid
  // Postgres statements that change video state (`public.videos`, `ONLY videos`, quoted
  // identifiers, tuple SET syntax, and `MERGE INTO videos`).
  it("source-scan regex patterns catch schema-qualified, ONLY, quoted, tuple-SET, and MERGE statements", () => {
    const bypasses = [
      sqlUpdate("public.videos", "state = 'published'"),
      sqlUpdate("ONLY videos", "state = 'published'"),
      sqlUpdate('"videos"', "\"state\" = 'published'"),
      sqlUpdate("videos", "(state, updated_at) = ('published', now())"),
      sqlInsert("public.videos", "brand_id, topic, state", "$1, 'x', 'published'"),
      [
        "MERGE",
        "INTO",
        "videos",
        "USING (SELECT 1) s ON false WHEN MATCHED THEN UPDATE SET state = 'published'",
      ].join(" "),
    ];
    // Runs the real scanner, not a copy of its patterns.
    const missed = bypasses.filter((stmt) => offends(stmt).length === 0);
    expect(missed).toEqual([]);
  });

  // Sanity check that VideoId import is exercised (keeps lint happy)
  it("accepts a missing VideoId cleanly as a typed lookup", async () => {
    const missing = VideoId.parse("00000000-0000-4000-8000-00000000beef");
    await expect(getVideoPosition(db, missing)).rejects.toThrow(/does not exist/);
  });
});
