import { createLogger, detectSensitive, HOUR, ManualClock, type SourceItem } from "@studio/core";
import {
  createVideo,
  getBrandBySlug,
  itemsRead,
  listCandidates,
  type Brand,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  COOLDOWN_MS,
  FakeEmbedder,
  fixtureHttp,
  fixtureSources,
  HTTP_FIXTURES,
  SOURCE_TIMEOUT_MS,
  reddit,
  runScout,
  type ResearchSource,
  type ScoutDeps,
} from "../src/scout/index";

let db: Db;
let brand: Brand;
const embedder = new FakeEmbedder();
const log = createLogger(() => {});
beforeAll(async () => {
  db = await createTestDb();
  brand = (await getBrandBySlug(db, "demo"))!;
});
afterAll(() => db.close());

function deps(sources: ResearchSource[], start = "2026-12-19T18:00:00Z") {
  return { db, clock: new ManualClock(start), sources, embedder, log } satisfies ScoutDeps;
}
function source(kind: ResearchSource["kind"], poll: ResearchSource["poll"]): ResearchSource {
  return { kind, isConfigured: () => true, poll };
}
const item: SourceItem = {
  source: "youtube_channel",
  sourceItemId: "sample",
  authorId: "sample",
  title: "New storage formats",
  url: "https://example.org",
  publishedAt: "2026-12-19T08:00:00Z",
  stats: { views: 100 },
};

it("fixtureHttp refuses unknown URLs and Reddit skips missing app credentials", async () => {
  const http = fixtureHttp(HTTP_FIXTURES);
  await expect(http.get("https://example.org")).rejects.toThrow(/unrecorded/i);
  expect(reddit(http, {}).isConfigured(brand)).toBe(false);
});

it("returns healthy items while another source throws and another hangs", async () => {
  let started!: () => void;
  const hanging = new Promise<void>((resolve) => {
    started = resolve;
  });
  const sources = [
    source("rss", () => {
      throw new Error("secret");
    }),
    source("instagram", () => {
      started();
      return new Promise(() => {});
    }),
    source("youtube_channel", () => Promise.resolve([item])),
  ];
  const d = deps(sources);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const pending = runScout(d, brand);
    await hanging;
    await vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS);
    const report = await pending;
    expect(report.sources.map((r) => r.status)).toEqual(["failed", "failed", "ok"]);
    expect(report.sources[1]?.error).toMatch(/timed out/);
    expect(report.ranked.map((r) => r.item)).toEqual([item]);
    expect(JSON.stringify(report)).not.toContain("secret");
  } finally {
    vi.useRealTimers();
  }
});

it("persists a breaker across runs and admits one successful trial after cooldown", async () => {
  const poll = vi.fn((): Promise<SourceItem[]> => {
    throw new Error("offline");
  });
  const s = source("reddit", poll);
  const d = deps([s]);
  for (let i = 0; i < 3; i++) expect((await runScout(d, brand)).sources[0]?.status).toBe("failed");
  expect((await runScout({ ...d }, brand)).sources[0]?.status).toBe("skipped_breaker_open");
  expect(poll).toHaveBeenCalledTimes(3);
  d.clock.advance(COOLDOWN_MS);
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  poll
    .mockImplementationOnce(async () => {
      started();
      await gate;
      return [];
    })
    .mockResolvedValue([]);
  const trial = runScout(d, brand);
  await ready;
  expect((await runScout(d, brand)).sources[0]?.status).toBe("skipped_breaker_open");
  finish();
  expect((await trial).sources[0]?.status).toBe("ok");
  expect((await runScout(d, brand)).sources[0]?.status).toBe("ok");
});

it("updates the same candidate and preserves velocity on retry across local midnight", async () => {
  let views = 100;
  const d = deps([
    source("youtube_channel", () => Promise.resolve([{ ...item, stats: { views } }])),
  ]);
  const first = await runScout(d, brand);
  d.clock.advance(2 * HOUR);
  views = 350;
  const second = await runScout(d, brand);
  expect(second.ranked[0]?.candidateId).toEqual(first.ranked[0]?.candidateId);
  expect(second.ranked[0]?.scores.velocity).toBe(125);
  expect(await runScout(d, brand)).toEqual(second);
  const rows = await listCandidates(db, brand.id);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    prevStats: { views: 100 },
    prevPolledAt: new Date(first.polledAt),
    outlierMethod: "growth_curve",
    item: { stats: { views: 350 } },
  });
  for (const day of ["2026-12-19", "2026-12-20"])
    expect(await itemsRead(db, brand.id, day)).toEqual([
      { source: "youtube_channel", itemsRead: 1 },
    ]);
});

it("ranks all demo recordings, rejects a paraphrase with its reason and counts distinct reads per source per day", async () => {
  const topic = "A faster compiler released by Python";
  const [topicEmbedding] = await embedder.embed([topic]);
  await createVideo(db, { brandId: brand.id, topic, topicEmbedding }, { actor: "test" });
  const d: ScoutDeps = {
    ...deps(fixtureSources(), "2026-12-21T08:00:00Z"),
    rateFit: (_, candidates) =>
      Promise.resolve(
        candidates.map(({ candidateId, item }) => ({
          candidateId,
          fit: item.title.includes("satellite") ? 10 : 6,
          reason: "fixture",
        })),
      ),
  };
  const report = await runScout(d, brand);
  expect(report.sources.map((s) => s.status)).toEqual(Array(6).fill("ok"));
  expect(report.sources.map((s) => s.itemsRead)).toEqual([10, 2, 20, 2, 10, 2]);
  expect(report.repeatsDropped).toBe(1);
  expect(report.ranked).toHaveLength(45);
  expect(report.ranked[0]).toMatchObject({
    item: { sourceItemId: "fixture0000", durationSec: 64 },
    scores: { fit: 10 },
  });
  expect(report.ranked[0]?.scores.outlier).toBeGreaterThan(10);
  expect(report.ranked.some((r) => detectSensitive(r.item.title).includes("election"))).toBe(true);
  expect(report.ranked.some((r) => r.item.title.includes("Celebrity gossip"))).toBe(true);
  expect(report.ranked.some((r) => r.item.title.includes("sourdough"))).toBe(true);
  expect(report.ranked.some((r) => r.item.title.includes("faster compiler"))).toBe(false);
  expect(await runScout(d, brand)).toEqual(report);
  const rows = await listCandidates(db, brand.id);
  expect(rows.filter((r) => r.verdict === "rejected")).toMatchObject([
    { verdictReason: "Repeat of " + topic },
  ]);
  expect(await itemsRead(db, brand.id, "2026-12-21")).toEqual(
    expect.arrayContaining(report.sources.map(({ source, itemsRead }) => ({ source, itemsRead }))),
  );
});
