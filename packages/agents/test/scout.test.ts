import { createLogger, detectSensitive, HOUR, ManualClock, type SourceItem } from "@studio/core";
import {
  createVideo,
  getBrandBySlug,
  itemsRead,
  listCandidates,
  listScoutPolls,
  scoutSourceSummary,
  setCandidateVerdict,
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
  hackerNews,
  instagram,
  pollSource,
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
    expect(await listScoutPolls(db, brand.id, "2026-12-19")).toMatchObject([
      { source: "instagram", status: "failed", errorCategory: "timeout", fetched: 0 },
      { source: "rss", status: "failed", errorCategory: "other", fetched: 0 },
      {
        source: "youtube_channel",
        status: "ok",
        errorCategory: null,
        fetched: 1,
        newItems: 1,
        refreshedItems: 0,
        startedAt: d.clock.now(),
        finishedAt: d.clock.now(),
      },
    ]);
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
  expect(
    (await listScoutPolls(db, brand.id, "2026-12-19", "reddit")).map((row) => row.status),
  ).toEqual(["failed", "failed", "failed", "skipped_breaker_open"]);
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
  expect(report.duplicatesFolded).toBe(1);
  expect(report.ranked).toHaveLength(44);
  expect(report.ranked[0]).toMatchObject({
    item: { sourceItemId: "fixture0000", durationSec: 64 },
    scores: { fit: 10 },
  });
  expect(report.ranked[0]?.scores.outlier).toBeGreaterThan(10);
  expect(report.ranked.some((r) => detectSensitive(r.item.title).includes("election"))).toBe(true);
  expect(report.ranked.some((r) => r.item.title.includes("Celebrity gossip"))).toBe(true);
  expect(report.ranked.some((r) => r.item.title.includes("sourdough"))).toBe(true);
  expect(report.ranked.some((r) => r.item.title.includes("faster compiler"))).toBe(false);
  const retry = await runScout(d, brand);
  expect(retry.ranked).toEqual(report.ranked);
  expect(retry.duplicatesFolded).toBe(0);
  expect(retry.repeatsDropped).toBe(0);
  for (const source of retry.sources) {
    expect(source.newItems).toBe(0);
    expect(source.refreshedItems).toBe(source.itemsRead);
  }
  const rows = await listCandidates(db, brand.id);
  expect(rows.filter((r) => r.verdict === "rejected").map((r) => r.verdictReason)).toEqual(
    expect.arrayContaining(["Repeat of " + topic, expect.stringMatching(/^Duplicate of /)]),
  );
  expect(await itemsRead(db, brand.id, "2026-12-21")).toEqual(
    expect.arrayContaining(report.sources.map(({ source, itemsRead }) => ({ source, itemsRead }))),
  );
});

it("records safe categories for offline HTTP and parser failures and retains yesterday's success", async () => {
  const lines: string[] = [];
  let status = 200;
  let body = "[]";
  const hn = hackerNews({ get: () => Promise.resolve({ status, body }) });
  const d = {
    ...deps([hn], "2026-12-22T08:00:00Z"),
    log: createLogger((line) => lines.push(line)),
  };
  const success = d.clock.now();
  await runScout(d, brand);
  d.clock.advance(24 * HOUR);
  body = "private fetched text";
  const cases = [
    [400, "http_client_error"],
    [503, "http_server_error"],
    [429, "rate_limited"],
    [401, "not_authorised"],
    [200, "invalid_response"],
  ] as const;
  for (const [code, category] of cases) {
    status = code;
    const report = await runScout(d, brand);
    expect(report.sources[0]).toMatchObject({ status: "failed", errorCategory: category });
    expect(JSON.stringify(report)).not.toContain(body);
    d.clock.advance(COOLDOWN_MS);
  }
  expect(lines).toHaveLength(cases.length);
  expect(lines.join("")).not.toContain(body);
  const polls = await listScoutPolls(db, brand.id, "2026-12-23", "hackernews");
  expect(polls).toMatchObject(
    cases.map(([, errorCategory]) => ({
      status: "failed",
      fetched: 0,
      newItems: 0,
      refreshedItems: 0,
      errorCategory,
    })),
  );
  expect(
    (await scoutSourceSummary(db, brand.id, "2026-12-23")).find(
      (row) => row.source === "hackernews",
    ),
  ).toEqual({
    source: "hackernews",
    lastSuccessAt: success,
    fetched: 0,
    newItems: 0,
    refreshedItems: 0,
  });
});

it("refreshes an approved item the next day without ranking it and separates poll totals from distinct reads", async () => {
  let views = 100;
  const d = deps(
    [
      source("youtube_channel", () =>
        Promise.resolve([{ ...item, sourceItemId: "approved", stats: { views } }]),
      ),
    ],
    "2026-12-24T08:00:00Z",
  );
  const first = await runScout(d, brand);
  const id = first.ranked[0]!.candidateId;
  expect(first.sources[0]).toMatchObject({ newItems: 1, refreshedItems: 0 });
  await setCandidateVerdict(db, id, "approved", "editor pick", "editor", d.clock.now());
  d.clock.advance(24 * HOUR);
  views = 340;
  const next = await runScout(d, brand);
  expect(next.ranked).toEqual([]);
  expect(next.sources[0]).toMatchObject({ newItems: 0, refreshedItems: 1 });
  expect((await listCandidates(db, brand.id)).find((row) => row.candidateId === id)).toMatchObject({
    verdict: "approved",
    verdictReason: "editor pick",
    item: { stats: { views } },
    scores: { velocity: 10 },
  });
  expect((await runScout(d, brand)).ranked).toEqual([]);
  expect(await itemsRead(db, brand.id, "2026-12-25")).toEqual([
    { source: "youtube_channel", itemsRead: 1 },
  ]);
  expect(
    (await scoutSourceSummary(db, brand.id, "2026-12-25")).find(
      (row) => row.source === "youtube_channel",
    ),
  ).toEqual({
    source: "youtube_channel",
    lastSuccessAt: d.clock.now(),
    fetched: 2,
    newItems: 0,
    refreshedItems: 2,
  });
});

it("folds cross-source paraphrases into the higher score and records the winner's ID", async () => {
  const d = deps(
    [
      source("rss", () =>
        Promise.resolve([
          {
            ...item,
            source: "rss",
            sourceItemId: "low",
            title: "India launches satellite weather radar",
            stats: {},
          },
        ]),
      ),
      source("reddit", () =>
        Promise.resolve([
          {
            ...item,
            source: "reddit",
            sourceItemId: "high",
            title: "Indian satellite weather radar unveiled today",
            stats: {},
          },
        ]),
      ),
    ],
    "2026-12-26T08:00:00Z",
  );
  const report = await runScout(
    {
      ...d,
      rateFit: (_, candidates) =>
        Promise.resolve(
          candidates.map(({ candidateId, item }) => ({
            candidateId,
            fit: item.source === "rss" ? 1 : 10,
            reason: "test",
          })),
        ),
    },
    brand,
  );
  expect(report.duplicatesFolded).toBe(1);
  expect(report.ranked).toMatchObject([{ item: { sourceItemId: "high" } }]);
  expect(
    (await listCandidates(db, brand.id)).find((row) => row.item.sourceItemId === "low"),
  ).toMatchObject({
    verdict: "rejected",
    verdictBy: "scout",
    verdictReason: "Duplicate of " + report.ranked[0]!.candidateId,
  });
});

it("records unconfigured sources and commits successful polls before scoring can fail", async () => {
  const d = deps(
    [
      reddit(fixtureHttp(HTTP_FIXTURES), {}),
      source("rss", () => Promise.resolve([{ ...item, source: "rss", sourceItemId: "saved" }])),
    ],
    "2026-12-27T08:00:00Z",
  );
  await expect(
    runScout({ ...d, rateFit: () => Promise.reject(new Error("Unavailable")) }, brand),
  ).rejects.toThrow("Unavailable");
  expect(await listScoutPolls(db, brand.id, "2026-12-27")).toMatchObject([
    { source: "reddit", status: "not_configured", errorCategory: null, fetched: 0 },
    { source: "rss", status: "ok", fetched: 1, newItems: 1, refreshedItems: 0 },
  ]);
  expect(
    (await scoutSourceSummary(db, brand.id, "2026-12-27")).find((row) => row.source === "rss"),
  ).toMatchObject({ newItems: 1, refreshedItems: 0, fetched: 1 });
});

it("ignores a stale poll without replacing the latest observations", async () => {
  const current = { ...item, sourceItemId: "out-of-order" };
  const newer = source(item.source, () => Promise.resolve([current]));
  const stale = source(item.source, () =>
    Promise.resolve([{ ...current, title: "Old title", stats: { views: 1 } }]),
  );
  const d = deps([], "2026-12-31T12:00:00Z");
  expect((await pollSource(d, brand, newer)).observations).toHaveLength(1);
  const late = await pollSource(d, brand, stale, 1000, new Date("2026-12-31T11:00:00Z"));
  expect(late.observations).toEqual([]);
  expect(late.report.refreshedItems).toBe(0);
  expect(
    (await listCandidates(db, brand.id)).find(
      (row) => row.item.sourceItemId === current.sourceItemId,
    )?.item,
  ).toMatchObject({ title: current.title, stats: current.stats });
});

it("makes no Instagram HTTP fallback when discovery is absent or fails", async () => {
  const fetch = vi.fn(() => Promise.reject(new Error("unexpected HTTP")));
  vi.stubGlobal("fetch", fetch);
  try {
    expect(await instagram().poll(brand)).toEqual([]);
    const discover = vi.fn(() => Promise.reject(new Error("discovery unavailable")));
    await expect(instagram(discover).poll(brand)).rejects.toThrow("discovery unavailable");
    expect(discover).toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("holds unrelated zero vectors without rating or folding them together", async () => {
  const posts = ["New compiler", "Chip supply"].map((title, i) => ({
    ...item,
    title,
    sourceItemId: "invalid-" + i,
  }));
  const d = deps([source(item.source, () => Promise.resolve(posts))], "2027-01-01T12:00:00Z");
  const rateFit = vi.fn(() => Promise.resolve([]));
  const invalid = {
    name: "invalid",
    embed: () => Promise.resolve([[], Array<number>(1024).fill(0)]),
  };
  const report = await runScout({ ...d, embedder: invalid, rateFit }, brand);
  expect(rateFit).not.toHaveBeenCalled();
  expect(report.ranked).toEqual([]);
  expect(report.duplicatesFolded).toBe(0);
});
