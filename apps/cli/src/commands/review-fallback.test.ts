import { expect, it } from "vitest";
import { ManualClock, Script } from "@studio/core";
import {
  applyVideoEvent,
  createVideo,
  DEMO_BRAND_ID,
  getLatestArtifact,
  saveArtifact,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { createRuntime, packagedByFallback, runReview } from "@studio/workflows";
import { temporary } from "../../../../packages/media/src/ffmpeg/run";
import { DiskStore } from "../../../../packages/storage/src/index";
import { demoOptions, demoRender } from "../../../../packages/workflows/src/review/demo";
import { inboxCommand } from "./inbox";
import { reviewCommand } from "./review";

it("keeps the fallback label visible on a held package and reports the missing reviewer", () =>
  temporary(async (dir) => {
    const db = await createTestDb();
    try {
      const clock = new ManualClock("2026-12-21T08:00:00Z");
      const rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
      const event = { actor: "test", at: clock.now() };
      const { videoId } = await createVideo(
        db,
        { brandId: DEMO_BRAND_ID, topic: "Kestrel update" },
        event,
      );
      await applyVideoEvent(db, videoId, { type: "topic_approved" }, event);
      await demoRender(rt, videoId, 50);
      const script = Script.parse((await getLatestArtifact(db, videoId, "script"))?.content);
      await saveArtifact(db, {
        videoId,
        kind: "script",
        createdBy: "test",
        content: { ...script, workingTitle: "Kestrel pricing update" },
      });
      const result = await runReview(rt, videoId, {
        ...demoOptions,
        inspect: () => Promise.resolve({ frames: ["sample.png"], quality: [] }),
      });
      expect(result.hold).toBe("reviewer_unavailable");
      expect(await packagedByFallback(db, videoId)).toBe(true);
      const lines: string[] = [];
      const ctx = {
        rt,
        args: [],
        values: { video: videoId, verbose: true },
        out: (text: string) => lines.push(text),
        fail: (message: string): never => {
          throw new Error(message);
        },
      };
      expect(await reviewCommand.run(ctx)).toBe(1);
      expect(lines.join("\n")).toContain("offline fallback");
      expect(lines.join("\n")).toContain("no recording at");
      lines.length = 0;
      await inboxCommand.run(ctx);
      expect(lines.join("\n")).toContain("offline fallback");
    } finally {
      await db.close();
    }
  }));
