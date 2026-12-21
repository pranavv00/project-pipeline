import { ACTIVE_STATES, HOLD_REASONS, VideoId, type VideoState } from "@studio/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DEMO_BRAND_ID,
  IllegalTransitionError,
  VideoNotFoundError,
  applyVideoEvent,
  createVideo,
  getVideoPosition,
  saveArtifact,
  saveReview,
  type Db,
} from "../src/index";
import { PASSING_SCORES, createTestDb, createVideoAt, recordTestReview } from "../src/testing";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());

async function history(videoId: VideoId): Promise<(VideoState | null)[][]> {
  const { rows } = await db.query<{ from_state: VideoState | null; to_state: VideoState }>(
    "SELECT from_state, to_state FROM video_events WHERE video_id = $1 ORDER BY id",
    [videoId],
  );
  return rows.map((r) => [r.from_state, r.to_state]);
}

const at = (state: Exclude<VideoState, "needs_human">, reworkCount = 0, reviewOnFile = false) => ({
  state,
  reworkCount,
  reviewOnFile,
});

describe("createVideo", () => {
  it("starts a video in candidate and records it", async () => {
    const { videoId, created } = await createVideo(
      db,
      { brandId: DEMO_BRAND_ID, topic: "Chip export rules" },
      { actor: "editor_in_chief" },
    );
    expect(created).toBe(true);
    expect(await getVideoPosition(db, videoId)).toEqual(at("candidate"));
    expect(await history(videoId)).toEqual([[null, "candidate"]]);
  });

  it("makes one video per candidate, however many times it is called", async () => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO candidates (brand_id, source, source_item_id, url, title)
       VALUES ($1, 'rss', 'item-1', 'https://example.com/a', 'A story') RETURNING id`,
      [DEMO_BRAND_ID],
    );
    const candidateId = rows[0]!.id as never;
    const video = { brandId: DEMO_BRAND_ID, candidateId, topic: "A story" };
    const first = await createVideo(db, video, { actor: "t" });
    const second = await createVideo(db, video, { actor: "t" });
    expect(first.created).toBe(true);
    expect(second).toEqual({ videoId: first.videoId, created: false });
  });
});

describe("applyVideoEvent", () => {
  it("moves the video and writes the audit row in one step", async () => {
    const videoId = await createVideoAt(db, "candidate");
    const result = await applyVideoEvent(
      db,
      videoId,
      { type: "topic_approved" },
      { actor: "operator" },
    );
    expect(result).toEqual({ position: at("approved"), applied: true });
    expect(await history(videoId)).toEqual([
      [null, "candidate"],
      ["candidate", "approved"],
    ]);
  });

  it("refuses an illegal move and leaves the video where it was", async () => {
    const videoId = await createVideoAt(db, "approved");
    await expect(
      applyVideoEvent(db, videoId, { type: "publish_confirmed" }, { actor: "publisher" }),
    ).rejects.toBeInstanceOf(IllegalTransitionError);
    expect((await getVideoPosition(db, videoId)).state).toBe("approved");
    expect(await history(videoId)).toHaveLength(2);
  });

  it("applies the same idempotency key once", async () => {
    const videoId = await createVideoAt(db, "approved");
    const options = { actor: "writer", idempotencyKey: "script:v1" };
    const first = await applyVideoEvent(db, videoId, { type: "script_written" }, options);
    // A retried activity sends the same event again after the video has moved on.
    const again = await applyVideoEvent(db, videoId, { type: "script_written" }, options);
    expect(first.applied).toBe(true);
    expect(again).toEqual({ position: at("scripted"), applied: false });
    expect(await history(videoId)).toHaveLength(3);
  });

  it("refuses a blank idempotency key instead of storing it", async () => {
    const videoId = await createVideoAt(db, "approved");
    for (const idempotencyKey of ["", "   "]) {
      await expect(
        applyVideoEvent(
          db,
          videoId,
          { type: "script_written" },
          { actor: "writer", idempotencyKey },
        ),
      ).rejects.toThrow(/cannot be blank/);
    }
    expect((await getVideoPosition(db, videoId)).state).toBe("approved");
  });

  it("holds a video with its reason and detail, then clears the detail on release", async () => {
    const videoId = await createVideoAt(db, "packaged");
    await recordTestReview(db, videoId);
    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "reviewer_unsure" },
      { actor: "reviewer", detail: "Two sources disagree on the launch date" },
    );
    expect(await getVideoPosition(db, videoId)).toEqual({
      state: "needs_human",
      heldFrom: "packaged",
      holdReason: "reviewer_unsure",
      reworkCount: 0,
      reviewOnFile: true,
    });
    const detail = async () =>
      (
        await db.query<{ state_detail: string | null }>(
          "SELECT state_detail FROM videos WHERE id = $1",
          [videoId],
        )
      ).rows[0]!.state_detail;
    expect(await detail()).toBe("Two sources disagree on the launch date");

    await expect(
      applyVideoEvent(
        db,
        videoId,
        { type: "human_released", to: "reviewed" },
        { actor: "operator" },
      ),
    ).rejects.toThrow(/confident review/);
    await applyVideoEvent(
      db,
      videoId,
      { type: "human_released", to: "packaged" },
      { actor: "operator" },
    );
    const released = await db.query<{
      state: string;
      held_from: string | null;
      hold_reason: string | null;
    }>("SELECT state, held_from, hold_reason FROM videos WHERE id = $1", [videoId]);
    expect(released.rows[0]).toEqual({ state: "packaged", held_from: null, hold_reason: null });
    expect(await detail()).toBeNull();
  });

  it("keeps the detail when a video ends in failed", async () => {
    const videoId = await createVideoAt(db, "candidate");
    await applyVideoEvent(
      db,
      videoId,
      { type: "rejected" },
      { actor: "operator", detail: "Off-brand" },
    );
    const { rows } = await db.query<{ state_detail: string }>(
      "SELECT state_detail FROM videos WHERE id = $1",
      [videoId],
    );
    expect(rows[0]!.state_detail).toBe("Off-brand");
  });

  it("stores every hold reason from every active state", async () => {
    // The database lists the allowed values too. This fails if the two lists drift apart.
    for (const state of ACTIVE_STATES) {
      const videoId = await createVideoAt(db, state);
      const reason = HOLD_REASONS[ACTIVE_STATES.indexOf(state) % HOLD_REASONS.length]!;
      const { position } = await applyVideoEvent(
        db,
        videoId,
        { type: "escalated", reason },
        { actor: "t" },
      );
      expect(position).toMatchObject({ state: "needs_human", heldFrom: state, holdReason: reason });
    }
    const videoId = await createVideoAt(db, "approved");
    for (const reason of HOLD_REASONS) {
      await applyVideoEvent(db, videoId, { type: "escalated", reason }, { actor: "t" });
      await applyVideoEvent(
        db,
        videoId,
        { type: "human_released", to: "approved" },
        { actor: "t" },
      );
    }
  });

  it("counts exactly 3 send-backs and refuses the fourth", async () => {
    const videoId = await createVideoAt(db, "packaged");
    for (let i = 1; i <= 3; i++) {
      await recordTestReview(db, videoId);
      const sent = await applyVideoEvent(
        db,
        videoId,
        { type: "review_sent_back", to: "packager" },
        { actor: "reviewer" },
      );
      expect(sent.position).toEqual(at("rendered", i));
      await applyVideoEvent(db, videoId, { type: "package_built" }, { actor: "packager" });
    }
    await recordTestReview(db, videoId);
    await expect(
      applyVideoEvent(
        db,
        videoId,
        { type: "review_sent_back", to: "packager" },
        { actor: "reviewer" },
      ),
    ).rejects.toThrow(/escalate instead/);
  });

  it("says so when the video does not exist", async () => {
    const missing = VideoId.parse("00000000-0000-4000-8000-00000000dead");
    await expect(
      applyVideoEvent(db, missing, { type: "topic_approved" }, { actor: "t" }),
    ).rejects.toBeInstanceOf(VideoNotFoundError);
  });

  it("serialises two events that race on one video", async () => {
    const videoId = await createVideoAt(db, "candidate");
    const results = await Promise.allSettled([
      applyVideoEvent(db, videoId, { type: "topic_approved" }, { actor: "a" }),
      applyVideoEvent(db, videoId, { type: "topic_approved" }, { actor: "b" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect((await getVideoPosition(db, videoId)).state).toBe("approved");
    expect(await history(videoId)).toHaveLength(2);
  });
});

describe("the review gate, checked against what is stored", () => {
  it("will not record a review that is not in the reviews table", async () => {
    const videoId = await createVideoAt(db, "packaged");
    await expect(
      applyVideoEvent(db, videoId, { type: "review_recorded" }, { actor: "someone" }),
    ).rejects.toThrow(/no review is stored/);
    expect(await getVideoPosition(db, videoId)).toEqual(at("packaged"));
  });

  it("will not pass or approve a video whose review never ran", async () => {
    const videoId = await createVideoAt(db, "packaged");
    await expect(
      applyVideoEvent(db, videoId, { type: "review_passed" }, { actor: "reviewer" }),
    ).rejects.toBeInstanceOf(IllegalTransitionError);

    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "reviewer_unavailable" },
      { actor: "reviewer", detail: "The review agent timed out twice" },
    );
    await expect(
      applyVideoEvent(
        db,
        videoId,
        { type: "human_released", to: "reviewed" },
        { actor: "operator" },
      ),
    ).rejects.toBeInstanceOf(IllegalTransitionError);

    // Relabelling the hold does not help: there is still no review.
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
      { actor: "x" },
    );
    await expect(
      applyVideoEvent(
        db,
        videoId,
        { type: "human_released", to: "reviewed" },
        { actor: "operator" },
      ),
    ).rejects.toBeInstanceOf(IllegalTransitionError);

    // Running the review is the way through.
    await applyVideoEvent(
      db,
      videoId,
      { type: "human_released", to: "packaged" },
      { actor: "operator" },
    );
    await recordTestReview(db, videoId);
    const passed = await applyVideoEvent(
      db,
      videoId,
      { type: "review_passed" },
      { actor: "reviewer" },
    );
    expect(passed.position).toEqual(at("reviewed", 0, true));
  });

  it("voids a review when the package is replaced after it", async () => {
    const videoId = await createVideoAt(db, "packaged");
    await recordTestReview(db, videoId);
    // A new package version appears without the video going back through the packager.
    await saveArtifact(db, {
      videoId,
      kind: "package",
      content: { title: "Swapped" },
      createdBy: "x",
    });
    await expect(
      applyVideoEvent(db, videoId, { type: "review_passed" }, { actor: "reviewer" }),
    ).rejects.toThrow(/no passing review is stored for the video's current package/);
    expect((await getVideoPosition(db, videoId)).state).toBe("packaged");
  });

  it("will not schedule or confirm a video whose package was replaced after it was cleared", async () => {
    const videoId = await createVideoAt(db, "reviewed");
    await saveArtifact(db, {
      videoId,
      kind: "package",
      content: { title: "Swapped" },
      createdBy: "x",
    });
    await expect(
      applyVideoEvent(db, videoId, { type: "slot_assigned" }, { actor: "scheduler" }),
    ).rejects.toThrow(/replaced after it was cleared/);

    // Sending it back through review clears the new package, and then it can be scheduled.
    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "stage_failed" },
      { actor: "t" },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "human_released", to: "packaged" },
      { actor: "operator" },
    );
    await recordTestReview(db, videoId);
    await applyVideoEvent(db, videoId, { type: "review_passed" }, { actor: "reviewer" });
    const scheduled = await applyVideoEvent(
      db,
      videoId,
      { type: "slot_assigned" },
      { actor: "scheduler" },
    );
    expect(scheduled.position.state).toBe("scheduled");
  });

  it("records which package was cleared, and forgets it when the video goes back for review", async () => {
    const cleared = async (videoId: VideoId) =>
      (
        await db.query<{ cleared_package_id: string | null }>(
          "SELECT cleared_package_id FROM videos WHERE id = $1",
          [videoId],
        )
      ).rows[0]!.cleared_package_id;

    const videoId = await createVideoAt(db, "packaged");
    expect(await cleared(videoId)).toBeNull();
    await recordTestReview(db, videoId);
    expect(await cleared(videoId)).toBeNull();
    await applyVideoEvent(db, videoId, { type: "review_passed" }, { actor: "reviewer" });
    const first = await cleared(videoId);
    expect(first).not.toBeNull();

    // Scheduling and unscheduling keep the clearance.
    await applyVideoEvent(db, videoId, { type: "slot_assigned" }, { actor: "scheduler" });
    await applyVideoEvent(db, videoId, { type: "unscheduled" }, { actor: "operator" });
    expect(await cleared(videoId)).toBe(first);

    // Back to packaged for another review: nothing is cleared until it passes again.
    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "stale_topic" },
      { actor: "t" },
    );
    await applyVideoEvent(
      db,
      videoId,
      { type: "human_released", to: "packaged" },
      { actor: "operator" },
    );
    expect(await cleared(videoId)).toBeNull();
  });

  it("does not let the reviewer pass a video on a review that sent it back", async () => {
    const videoId = await createVideoAt(db, "packaged");
    const { artifact } = await saveArtifact(db, {
      videoId,
      kind: "package",
      content: { title: "A package" },
      createdBy: "packager",
    });
    await saveReview(db, {
      videoId,
      attempt: 1,
      packageArtifactId: artifact.id,
      scores: { ...PASSING_SCORES, facts: { score: 2, reason: "The launch date is wrong" } },
      verdict: "send_back",
      sendBackTo: "writer",
      summary: "One wrong fact",
      reviewer: "test",
    });
    await applyVideoEvent(db, videoId, { type: "review_recorded" }, { actor: "reviewer" });
    await expect(
      applyVideoEvent(db, videoId, { type: "review_passed" }, { actor: "reviewer" }),
    ).rejects.toThrow(/no passing review/);
    // The operator can still read that review and overrule it.
    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "review_exhausted" },
      { actor: "reviewer" },
    );
    const approved = await applyVideoEvent(
      db,
      videoId,
      { type: "human_released", to: "reviewed" },
      { actor: "operator" },
    );
    expect(approved.position.state).toBe("reviewed");
    await expect(
      applyVideoEvent(db, videoId, { type: "slot_assigned" }, { actor: "scheduler" }),
    ).rejects.toThrow(/review/);
    await saveReview(db, {
      videoId,
      attempt: 2,
      packageArtifactId: artifact.id,
      scores: PASSING_SCORES,
      verdict: "pass",
      reviewer: "operator",
      summary: "Reviewed and approved",
    });
    const scheduled = await applyVideoEvent(
      db,
      videoId,
      { type: "slot_assigned" },
      { actor: "scheduler" },
    );
    expect(scheduled.position.state).toBe("scheduled");
  });

  it("forgets the review when the video is sent back", async () => {
    const videoId = await createVideoAt(db, "packaged");
    await recordTestReview(db, videoId);
    const sent = await applyVideoEvent(
      db,
      videoId,
      { type: "review_sent_back", to: "writer" },
      { actor: "reviewer" },
    );
    expect(sent.position).toEqual(at("approved", 1, false));
  });
});

describe("the database guard", () => {
  it("rejects a change to any state column made with plain SQL", async () => {
    // A packaged video, so that no check constraint objects to any of these
    // values and the trigger is the only thing that can refuse them.
    const videoId = await createVideoAt(db, "packaged");
    const attempts = [
      "UPDATE videos SET state = 'published' WHERE id = $1",
      "UPDATE videos SET rework_count = 2 WHERE id = $1",
      "UPDATE videos SET review_on_file = true WHERE id = $1",
    ];
    for (const sql of attempts) {
      // Each statement changes one column, so each proves that column is guarded on its own.
      await expect(db.query(sql, [videoId]), sql).rejects.toThrow(/applyVideoEvent/);
    }
    expect(await getVideoPosition(db, videoId)).toEqual(at("packaged"));
  });

  it("rejects a held video's columns being edited one at a time", async () => {
    const videoId = await createVideoAt(db, "scripted");
    await applyVideoEvent(
      db,
      videoId,
      { type: "escalated", reason: "stage_failed" },
      { actor: "t" },
    );
    for (const sql of [
      "UPDATE videos SET held_from = 'packaged' WHERE id = $1",
      "UPDATE videos SET hold_reason = 'awaiting_approval' WHERE id = $1",
    ]) {
      await expect(db.query(sql, [videoId]), sql).rejects.toThrow(/applyVideoEvent/);
    }
  });

  it("rejects a video inserted in any state but a fresh candidate", async () => {
    for (const [columns, values] of [
      ["state", "'reviewed'"],
      ["rework_count", "2"],
      ["review_on_file", "true"],
    ]) {
      await expect(
        db.query(`INSERT INTO videos (brand_id, topic, ${columns}) VALUES ($1, 'x', ${values})`, [
          DEMO_BRAND_ID,
        ]),
        columns,
      ).rejects.toThrow(/created in state candidate|violates check/);
    }
  });

  it("still allows other columns to change", async () => {
    const videoId = await createVideoAt(db, "approved");
    await db.query("UPDATE videos SET flagged = true, angle = 'a new angle' WHERE id = $1", [
      videoId,
    ]);
    const { rows } = await db.query<{ flagged: boolean }>(
      "SELECT flagged FROM videos WHERE id = $1",
      [videoId],
    );
    expect(rows[0]!.flagged).toBe(true);
  });

  it("does not leave the writer's pass switched on for the next statement", async () => {
    const videoId = await createVideoAt(db, "candidate");
    // Run several writes, then try plain SQL on whatever connection comes next.
    await Promise.all(
      [1, 2, 3, 4, 5, 6].map(async () => {
        const id = await createVideoAt(db, "approved");
        await applyVideoEvent(db, id, { type: "script_written" }, { actor: "t" });
      }),
    );
    for (let i = 0; i < 12; i++) {
      await expect(
        db.query("UPDATE videos SET state = 'published' WHERE id = $1", [videoId]),
      ).rejects.toThrow(/applyVideoEvent/);
    }
  });

  it("keeps the audit trail append-only", async () => {
    const videoId = await createVideoAt(db, "approved");
    await expect(
      db.query("DELETE FROM video_events WHERE video_id = $1", [videoId]),
    ).rejects.toThrow(/append-only/);
    await expect(
      db.query("UPDATE video_events SET to_state = 'published' WHERE video_id = $1", [videoId]),
    ).rejects.toThrow(/append-only/);
    expect(await history(videoId)).toHaveLength(2);
  });
});
