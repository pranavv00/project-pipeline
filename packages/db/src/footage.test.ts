import { describe, expect, it } from "vitest";
import { createTestDb } from "./testing";
import { findVideoByEventKey, getVideoOrigin, setVideoOrigin } from "./footage";
import { DEMO_BRAND_ID } from "./seed";
import { applyVideoEvent, createVideo } from "./video-state";

describe("footage db helpers", () => {
  it("a new video is generated until intake marks it footage", async () => {
    const db = await createTestDb();
    try {
      const { videoId } = await createVideo(
        db,
        { brandId: DEMO_BRAND_ID, topic: "Clip", sensitive: false },
        { actor: "test" },
      );
      expect(await getVideoOrigin(db, videoId)).toBe("generated");
      await setVideoOrigin(db, videoId, "footage");
      expect(await getVideoOrigin(db, videoId)).toBe("footage");
    } finally {
      await db.close();
    }
  });

  it("the database refuses an unknown origin", async () => {
    const db = await createTestDb();
    try {
      const { videoId } = await createVideo(
        db,
        { brandId: DEMO_BRAND_ID, topic: "Clip", sensitive: false },
        { actor: "test" },
      );
      await expect(
        db.query("UPDATE videos SET origin='filmed' WHERE id=$1", [videoId]),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("a filmed video can be held for the operator's correction", async () => {
    const db = await createTestDb();
    try {
      const { videoId } = await createVideo(
        db,
        { brandId: DEMO_BRAND_ID, topic: "Clip", sensitive: false },
        { actor: "test" },
      );
      await setVideoOrigin(db, videoId, "footage");
      await applyVideoEvent(db, videoId, { type: "topic_approved" }, { actor: "test" });
      await applyVideoEvent(
        db,
        videoId,
        { type: "escalated", reason: "operator_correction" },
        { actor: "test" },
      );
      const { rows } = await db.query<{ hold_reason: string }>(
        "SELECT hold_reason FROM videos WHERE id=$1",
        [videoId],
      );
      expect(rows[0]?.hold_reason).toBe("operator_correction");
    } finally {
      await db.close();
    }
  });

  it("finds a video by its intake key", async () => {
    const db = await createTestDb();
    try {
      const { videoId } = await createVideo(
        db,
        { brandId: DEMO_BRAND_ID, topic: "Clip", sensitive: false },
        { actor: "test" },
      );
      await applyVideoEvent(
        db,
        videoId,
        { type: "topic_approved" },
        { actor: "test", idempotencyKey: "footage:intake:x" },
      );
      expect(await findVideoByEventKey(db, "footage:intake:x")).toBe(videoId);
      expect(await findVideoByEventKey(db, "footage:intake:missing")).toBeUndefined();
    } finally {
      await db.close();
    }
  });
});
