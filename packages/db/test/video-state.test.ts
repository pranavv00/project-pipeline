import { MAX_REWORKS, VideoId, type VideoState } from "@studio/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DEMO_BRAND_ID,
  IllegalTransitionError,
  VideoNotFoundError,
  applyVideoEvent,
  createVideo,
  getVideoPosition,
  type Db,
} from "../src/index";
import { createTestDb, createVideoAt } from "../src/testing";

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

describe("createVideo", () => {
  it("starts a video in candidate and records it", async () => {
    const { videoId, created } = await createVideo(
      db,
      { brandId: DEMO_BRAND_ID, topic: "Chip export rules" },
      { actor: "editor_in_chief" },
    );
    expect(created).toBe(true);
    expect(await getVideoPosition(db, videoId)).toEqual({ state: "candidate", reworkCount: 0 });
    expect(await history(videoId)).toEqual([[null, "candidate"]]);
  });

  it("makes one video per candidate, however many times it is called", async () => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO candidates (brand_id, source, source_item_id, url, title)
       VALUES ($1, 'rss', 'item-1', 'https://example.com/a', 'A story') RETURNING id`,
      [DEMO_BRAND_ID],
    );
    const candidateId = rows[0]!.id as never;
    const first = await createVideo(
      db,
      { brandId: DEMO_BRAND_ID, candidateId, topic: "A story" },
      { actor: "t" },
    );
    const second = await createVideo(
      db,
      { brandId: DEMO_BRAND_ID, candidateId, topic: "A story" },
      { actor: "t" },
    );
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
    expect(result).toEqual({ position: { state: "approved", reworkCount: 0 }, applied: true });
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
    expect(again).toEqual({ position: { state: "scripted", reworkCount: 0 }, applied: false });
    expect(await history(videoId)).toHaveLength(3);
  });

  it("holds a video with its reason and detail, and releases it", async () => {
    const videoId = await createVideoAt(db, "packaged");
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
    });
    const held = await db.query<{ state_detail: string }>(
      "SELECT state_detail FROM videos WHERE id = $1",
      [videoId],
    );
    expect(held.rows[0]!.state_detail).toBe("Two sources disagree on the launch date");

    await applyVideoEvent(
      db,
      videoId,
      { type: "human_released", to: "reviewed" },
      { actor: "operator" },
    );
    const released = await db.query<{
      state: string;
      held_from: string | null;
      state_detail: string | null;
    }>("SELECT state, held_from, state_detail FROM videos WHERE id = $1", [videoId]);
    expect(released.rows[0]).toEqual({ state: "reviewed", held_from: null, state_detail: null });
  });

  it("will not approve a video whose review never ran", async () => {
    const videoId = await createVideoAt(db, "packaged");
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
    // Running the review again is allowed.
    const retried = await applyVideoEvent(
      db,
      videoId,
      { type: "human_released", to: "packaged" },
      { actor: "operator" },
    );
    expect(retried.position.state).toBe("packaged");
  });

  it(`counts send-backs and refuses the one after ${MAX_REWORKS}`, async () => {
    const videoId = await createVideoAt(db, "packaged");
    for (let i = 1; i <= MAX_REWORKS; i++) {
      const sent = await applyVideoEvent(
        db,
        videoId,
        { type: "review_sent_back", to: "packager" },
        { actor: "reviewer" },
      );
      expect(sent.position).toEqual({ state: "rendered", reworkCount: i });
      await applyVideoEvent(db, videoId, { type: "package_built" }, { actor: "packager" });
    }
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
  });
});

describe("the database guard", () => {
  it("rejects a state change made with plain SQL", async () => {
    const videoId = await createVideoAt(db, "approved");
    await expect(
      db.query("UPDATE videos SET state = 'published' WHERE id = $1", [videoId]),
    ).rejects.toThrow(/applyVideoEvent/);
    await expect(
      db.query("UPDATE videos SET rework_count = 0, state = 'reviewed' WHERE id = $1", [videoId]),
    ).rejects.toThrow(/applyVideoEvent/);
    expect((await getVideoPosition(db, videoId)).state).toBe("approved");
  });

  it("rejects a video inserted in any state but candidate", async () => {
    await expect(
      db.query("INSERT INTO videos (brand_id, topic, state) VALUES ($1, 'x', 'reviewed')", [
        DEMO_BRAND_ID,
      ]),
    ).rejects.toThrow(/created in state candidate/);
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
});
