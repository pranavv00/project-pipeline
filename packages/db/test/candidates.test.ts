import { BrandId, HOUR } from "@studio/core";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  applyVideoEvent,
  authorHistory,
  createVideo,
  DEMO_BRAND_ID as brandId,
  nearestTopics,
  tryLockTopic,
  upsertCandidate,
  type Db,
} from "../src/index";
import { createTestDb } from "../src/testing";

let db: Db;
let other: BrandId;
const now = new Date("2026-12-21T08:00:00Z");
const embedding = Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));
beforeAll(async () => {
  db = await createTestDb();
  other = BrandId.parse(
    (
      await db.query(
        "INSERT INTO brands (slug,name,language,profile) VALUES ('second','Second','en','{}'::jsonb) RETURNING id",
      )
    ).rows[0]!.id,
  );
});
afterAll(() => db.close());

it("admits exactly one brand racing with a different key for the same embedding and expires stale locks", async () => {
  const lock = { now, embedding, expiresAt: new Date(now.getTime() + HOUR) };
  const a = { ...lock, brandId, topic: "launch" };
  const b = { ...lock, brandId: other, topic: "debut" };
  const winners = await Promise.all([tryLockTopic(db, a), tryLockTopic(db, b)]);
  expect(winners.filter((result) => result.acquired)).toHaveLength(1);
  const winner = winners[0].acquired ? a : b;
  const loser = winners[0].acquired ? b : a;
  const holder = { brandId: winner.brandId, topicKey: winner.topic };
  expect(winners.find((result) => !result.acquired)).toEqual({
    acquired: false,
    holder: { ...holder, sameBrand: false },
  });
  for (const topicKey of [winner.topic, "paraphrase"]) {
    expect(await tryLockTopic(db, { ...winner, topic: topicKey })).toEqual({
      acquired: false,
      holder: { ...holder, sameBrand: true },
    });
  }
  expect(
    await tryLockTopic(db, {
      ...loser,
      topic: "  " + winner.topic.toUpperCase() + "!",
      embedding: embedding.toReversed(),
    }),
  ).toEqual({ acquired: false, holder: { ...holder, sameBrand: false } });
  expect(
    await tryLockTopic(db, {
      ...loser,
      now: lock.expiresAt,
      expiresAt: new Date(now.getTime() + 2 * HOUR),
    }),
  ).toEqual({ acquired: true });
});
it("includes queued videos in memory and excludes failed or other-brand topics", async () => {
  const { videoId } = await createVideo(
    db,
    { brandId, topic: "compiler", topicEmbedding: embedding },
    { actor: "test" },
  );
  expect(await nearestTopics(db, brandId, embedding)).toMatchObject([{ distance: 0 }]);
  expect(await nearestTopics(db, other, embedding)).toEqual([]);
  await applyVideoEvent(db, videoId, { type: "failed" }, { actor: "test" });
  expect(await nearestTopics(db, brandId, embedding)).toEqual([]);
});
it("selects only the closest observation per other upload by this author", async () => {
  const item = {
    source: "youtube_chart" as const,
    sourceItemId: "id",
    url: "https://example.com",
    title: "demo",
    authorId: "channel",
    publishedAt: new Date(now.getTime() - 24 * HOUR).toISOString(),
    stats: { views: 320 },
  };
  await upsertCandidate(db, brandId, item, new Date(now.getTime() - 12 * HOUR));
  await upsertCandidate(db, brandId, { ...item, stats: { views: 900 } }, now);
  expect(await authorHistory(db, brandId, item, now)).toEqual([]);
  expect(
    await authorHistory(
      db,
      brandId,
      {
        ...item,
        source: "youtube_channel",
        sourceItemId: "other",
        publishedAt: new Date(now.getTime() - 12 * HOUR).toISOString(),
      },
      now,
    ),
  ).toEqual([{ views: 320, ageHours: 12 }]);
});
