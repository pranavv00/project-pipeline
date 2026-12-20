import { expect, it } from "vitest";
import { VideoId } from "@studio/core";
import { getBrandBySlug, type Lesson } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { analyzePerformance, createOfflineRunner } from "../src";

it("replays a structured performance lesson and retries bad evidence shapes", async () => {
  const db = await createTestDb();
  try {
    const brand = (await getBrandBySlug(db, "demo"))!;
    const videoIds = Array.from({ length: 10 }, (_, i) =>
      VideoId.parse("10000000-0000-4000-8000-00000000000" + i),
    );
    const lesson: Lesson = {
      platform: "youtube",
      metric: "views",
      direction: "grew",
      videoIds,
      statement: "Median 7-day views grew.",
    };
    const runner = createOfflineRunner({
      db,
      script: {
        performance_analyst: [
          { output: { lessons: [{ ...lesson, videoIds: videoIds.slice(1) }] } },
        ],
      },
    });
    expect(await analyzePerformance(runner, brand, [lesson])).toMatchObject([
      { direction: "grew", videoIds },
    ]);
    expect(
      (
        await db.query(
          "SELECT model,status FROM agent_runs WHERE role='performance_analyst' ORDER BY attempt",
        )
      ).rows,
    ).toEqual([
      { model: "script", status: "schema_error" },
      { model: "recording", status: "ok" },
    ]);
  } finally {
    await db.close();
  }
});
