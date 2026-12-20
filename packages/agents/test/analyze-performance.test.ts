import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { VideoId } from "@studio/core";
import { getBrandBySlug, type Lesson } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { analyzePerformance, createOfflineRunner, performanceFixtureKey } from "../src";

const ids = () => Array.from({ length: 10 }, () => VideoId.parse(randomUUID()));

/** The two trends the 14-day seeded learning run measures first. */
function seededTrends(): Lesson[] {
  return [
    {
      platform: "youtube",
      metric: "views",
      direction: "grew",
      videoIds: ids(),
      statement:
        "On youtube (news-v1), median 7-day views grew from 102 to 107 across two successive groups of five videos.",
    },
    {
      platform: "youtube",
      metric: "likes",
      direction: "dropped",
      videoIds: ids(),
      statement:
        "On youtube (news-v1), median 7-day likes dropped from 18 to 13 across two successive groups of five videos.",
    },
  ];
}

it("replays the recording for the seeded evidence whatever the video ids, and retries a bad pick", async () => {
  const db = await createTestDb();
  try {
    const brand = (await getBrandBySlug(db, "demo"))!;
    const trends = seededTrends();
    const runner = createOfflineRunner({
      db,
      script: {
        performance_analyst: [
          {
            output: {
              lessons: [{ trend: 1, platform: "youtube", metric: "likes", direction: "grew" }],
            },
          },
        ],
      },
    });
    expect(await analyzePerformance(runner, brand, trends)).toEqual(
      trends.map(({ platform, metric, direction, videoIds }) => ({
        platform,
        metric,
        direction,
        videoIds,
      })),
    );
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

it("leaves no lesson offline when no recording matches the evidence", async () => {
  const db = await createTestDb();
  try {
    const brand = (await getBrandBySlug(db, "demo"))!;
    const trends = seededTrends().map((t) => ({
      ...t,
      statement: t.statement.replace("102 to 107", "1 to 2"),
    }));
    expect(performanceFixtureKey(trends)).not.toBe(performanceFixtureKey(seededTrends()));
    const runner = createOfflineRunner({ db });
    expect(await analyzePerformance(runner, brand, trends)).toEqual([]);
    expect(
      (await db.query("SELECT model,status FROM agent_runs WHERE role='performance_analyst'")).rows,
    ).toEqual([{ model: null, status: "error" }]);
  } finally {
    await db.close();
  }
});
