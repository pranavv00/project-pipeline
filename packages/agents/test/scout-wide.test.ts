import { UNTRUSTED_PREAMBLE } from "../src/runner/prompt";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, access, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { afterAll, beforeAll, it, expect, vi } from "vitest";
import { createLogger, ManualClock, HOUR, longestSharedRun } from "@studio/core";
import { getBrandBySlug, listBrandStyles, type Brand, type Db } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import {
  FakeEmbedder,
  HTTP_FIXTURES,
  createOfflineRunner,
  allowRehearsalScripts,
  runScout,
  wideFixtures,
  watchVideo,
  FormatCard,
  safeCard,
  graphInstagram,
  requestWithin,
  reserveTag,
  googleSearch,
  syndicated,
  reddit,
  xPosts,
  youtubeChannels,
  youtubeChart,
  metered,
  pollSource,
  writeFormatBrief,
  writeScript,
  type ResearchSource,
  type PostClient,
} from "../src";

let db: Db, brand: Brand;
const clock = new ManualClock("2026-12-21T08:00:00Z");
const fixture = async (name: string) => ({
  status: 200,
  body: await readFile(join(HTTP_FIXTURES, "wide", name + ".json"), "utf8"),
});
const deps = () => ({
  db,
  clock,
  log: createLogger(() => {}),
  embedder: new FakeEmbedder(),
  sources: [],
});
beforeAll(async () => {
  db = await createTestDb();
  brand = (await getBrandBySlug(db, "demo"))!;
  Object.assign(brand.profile.sources, {
    queries: ["india tech"],
    instagramAccounts: ["sample"],
    instagramHashtags: ["demo"],
    linkedinFeeds: ["https://publisher.example/feed"],
    googleTrendsRegion: "IN",
    watchMediaIds: ["501", "502"],
  });
});
afterAll(() => db.close());

it("replays search, account, list, CSE, News, Trending Now and publisher feeds offline", async () => {
  for (const [i, source] of wideFixtures().entries()) {
    const result = await source.poll(brand);
    expect(result).toHaveLength([4, 2, 2, 1, 2][i]!);
    expect(result.every((r) => r.sourceItemId.startsWith(source.kind + ":"))).toBe(true);
  }
  const x = wideFixtures()[0]!;
  const report = await runScout({ ...deps(), sources: [x] }, brand);
  expect(report.ranked[0]?.scores.outlier).toBeGreaterThan(0);
  clock.advance(HOUR);
  const updated: ResearchSource = {
    ...x,
    poll: async (b) =>
      (await x.poll(b)).map((i) => ({ ...i, stats: { ...i.stats, points: i.stats.points! + 50 } })),
  };
  expect(
    (await runScout({ ...deps(), sources: [updated] }, brand)).ranked[0]?.scores.velocity,
  ).toBe(50);
});

it("paginates Reddit and both short searches, and charges search separately from hydration", async () => {
  const get = vi.fn((url: string) => fixture(url.includes("after=") ? "reddit1" : "reddit0"));
  const posts = await reddit(
    { get, post: () => fixture("../reddit-token") },
    { REDDIT_CLIENT_ID: "a", REDDIT_CLIENT_SECRET: "b", REDDIT_USER_AGENT: "c" },
  ).poll(brand);
  expect(posts).toHaveLength(2);
  expect(get.mock.calls[1]?.[0]).toContain("after=t3_demo0");
  const yt = vi.fn((url: string) =>
    fixture(
      url.includes("/channels?")
        ? "../channels"
        : url.includes("/playlistItems?")
          ? "../playlist-0"
          : url.includes("/search?")
            ? url.includes("pageToken")
              ? "short1"
              : "short0"
            : "../videos",
    ),
  );
  const http = metered({ get: yt, post: yt }, deps(), "youtube", 10000);
  await youtubeChannels(http, "test").poll(brand);
  const searches = yt.mock.calls.filter(([u]) => u.includes("/search?"));
  expect(searches).toHaveLength((brand.profile.sources.youtubeChannels.length + 1) * 2);
  expect(searches.every(([u]) => u.includes("videoDuration=short"))).toBe(true);
  expect(
    (await db.query("SELECT * FROM quota_ledger WHERE scope_id='youtube_search'")).rows.length,
  ).toBe(searches.length);
});

it("reserves only thirty distinct rolling tags for the same account, including retries", async () => {
  for (let n = 0; n < 30; n++) expect(await reserveTag(deps(), "A", "Tag" + n)).toBe(true);
  expect(await reserveTag(deps(), "A", "31")).toBe(false);
  clock.advance(HOUR);
  expect(await reserveTag(deps(), "A", "tag0")).toBe(true);
  expect(await reserveTag(deps(), "B", "31")).toBe(true);
  clock.advance(167 * HOUR);
  expect(await reserveTag(deps(), "A", "31")).toBe(true);
});
it("holds a daily request budget through Pacific midnight and respects successful exhausted headers", async () => {
  const send = vi.fn(() => fixture("short1"));
  await requestWithin(deps(), "cse", 1, send);
  await expect(requestWithin(deps(), "cse", 1, send)).rejects.toThrow("429");
  expect(send).toHaveBeenCalledTimes(1);
  clock.advance(24 * HOUR);
  await requestWithin(deps(), "cse", 1, send);
  await requestWithin(deps(), "reddit-headers", 3, async () => ({
    ...(await fixture("reddit0")),
    headers: { "X-Ratelimit-Remaining": "0", "X-Ratelimit-Reset": "12" },
  }));
  await expect(requestWithin(deps(), "reddit-headers", 3, send)).rejects.toThrow("429");
  clock.advance(12000);
  await requestWithin(deps(), "reddit-headers", 3, send);
});

function adapters(raw: PostClient) {
  const build = (kind: string) => metered(raw, deps(), "test-" + kind, 100);
  return [
    xPosts(build("x"), "token"),
    googleSearch(build("google"), "key", "cx"),
    syndicated(build("news"), "google_news"),
    syndicated(build("trends"), "google_trends"),
    syndicated(build("linkedin"), "linkedin"),
    youtubeChannels(build("yt"), "key"),
    youtubeChart(build("chart"), "key"),
    reddit(build("reddit"), {
      REDDIT_CLIENT_ID: "a",
      REDDIT_CLIENT_SECRET: "b",
      REDDIT_USER_AGENT: "c",
    }),
    graphInstagram(deps(), () => Promise.resolve({ node: "999", get: (path) => raw.get(path) })),
  ];
}
it("every adapter refuses malformed data, opens on auth, and waits for reset without a retry loop", async () => {
  let status = 200;
  const send = vi.fn(() =>
    Promise.resolve({ status, body: "{}", headers: { "Retry-After": "23" } }),
  );
  for (const source of adapters({ get: send, post: send })) {
    status = 200;
    const poll = () => pollSource(deps(), brand, source);
    expect((await poll()).report.errorCategory, source.kind).toBe("invalid_response");
    status = 401;
    expect((await poll()).report.errorCategory).toBe("not_authorised");
    status = 429;
    send.mockClear();
    const healthy: ResearchSource = {
      kind: "hackernews",
      tier: "collector",
      isConfigured: () => true,
      poll: () => Promise.resolve([]),
    };
    const reports = (await runScout({ ...deps(), sources: [source, healthy] }, brand)).sources;
    expect(reports.map((s) => s.status)).toEqual(["skipped_breaker_open", "ok"]);
    expect(reports[1]?.tier).toBe("collector");
    clock.advance(HOUR);
    expect((await poll()).report.errorCategory).toBe("rate_limited");
    clock.advance(22000);
    expect((await poll()).report.status).toBe("skipped_breaker_open");
    expect(send).toHaveBeenCalledTimes(1);
    clock.advance(1000);
    expect((await poll()).report.errorCategory).toBe("rate_limited");
    clock.advance(HOUR);
  }
});

const card = FormatCard.parse({
  hookFirstTwoSeconds: "question",
  beats: ["demo", "evidence", "reveal", "recap", "action"],
  visual: "montage",
  captions: "labels",
  action: "visit",
  likelyDriver: "utility",
  wordsPerMinute: 150,
  cutsPerMinute: 10,
  seconds: 25,
});
it("pages discovery and both hashtag edges but watches only the best cleared own clip once", async () => {
  const get = vi.fn((path: string, params: Record<string, string>) =>
    fixture(
      path === "ig_hashtag_search"
        ? "hashtag"
        : (path === "111" ? "discovery" : "media") +
            (params.after || params.fields?.includes(".after") ? "1" : "0"),
    ),
  );
  const source = graphInstagram(deps(), () => Promise.resolve({ node: "111", get }));
  brand.profile.dailyWatchBudget = 1;
  const watch = vi.fn(() => Promise.resolve(card));
  const run = () => runScout({ ...deps(), sources: [source], watch }, brand);
  const result = await run();
  expect(get.mock.calls.map((c) => c[0])).toEqual([
    "111",
    "111",
    "ig_hashtag_search",
    "44/top_media",
    "44/top_media",
    "44/recent_media",
    "44/recent_media",
    "111/media",
    "111/media",
  ]);
  expect(result.sources[0]).toMatchObject({ itemsRead: 8, duplicateItems: 6, watched: 1 });
  expect(watch).toHaveBeenCalledWith(expect.stringContaining("sample1.mp4"));
  expect(JSON.stringify(result)).not.toContain("secret");
  await run();
  expect(watch).toHaveBeenCalledTimes(1);
  const { rows } = await db.query(
    "SELECT * FROM research_daily WHERE source='instagram' AND watched>0",
  );
  expect(rows[0]).toMatchObject({
    items_read: 16,
    new_items: 2,
    refreshed_items: 2,
    watched: 1,
    duplicate_items: 12,
  });
});

it("extracts real frames, keeps speech local, cleans success and failure, and handles missing Whisper", async () => {
  const transcript = "private narration here stays away from the writing agent";
  // "Rural maps" has no recorded script; rehearse one.
  const runner = allowRehearsalScripts(createOfflineRunner({ db, clock }));
  let dir = "";
  const download = async (_url: string, path: string) => {
    dir = dirname(path);
    await promisify(execFile)("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=120x160:rate=12",
      "-f",
      "lavfi",
      "-i",
      "sine",
      "-t",
      "2",
      "-threads",
      "1",
      path,
    ]);
  };
  const mock = join(HTTP_FIXTURES, "wide", "short1.json");
  const whisper = async (_url: string, path: string) => {
    await download(_url, path);
    await writeFile(
      join(dir, "whisper"),
      '#!/bin/sh\necho "' + transcript + '" > "$9.txt"\necho "0,1500,ignored" > "$9.csv"\n',
      {
        mode: 0o700,
      },
    );
  };
  const result = await watchVideo(runner, brand.id, "fixture", {
    download: whisper,
    model: mock,
    get whisper() {
      return join(dir, "whisper");
    },
  });
  expect(result.wordsPerMinute).toBe(270);
  expect(longestSharedRun(JSON.stringify(result), transcript)).toBeLessThan(6);
  expect(() => safeCard(card, "question demo evidence reveal recap action")).toThrow("Unsafe");
  await expect(access(dir)).rejects.toThrow();
  expect(result.reading).toBe("structural");
  expect(result.signals).toMatchObject({ speechInFirstTwo: true, speechShare: 0.75 });
  const silent = await watchVideo(
    {
      mode: "live",
      run: (request) => {
        expect(request.system.startsWith(UNTRUSTED_PREAMBLE)).toBe(true);
        expect(request.prompt).toContain('<data source="measured structure">');
        expect(request.tools).toBe("none");
        return runner.run(request);
      },
    },
    brand.id,
    "fixture",
    {
      download,
      model: mock,
      whisper: "/absent",
    },
  );
  expect(silent.reading).toBe("agent");
  expect(silent.wordsPerMinute).toBeNull();
  await expect(access(dir)).rejects.toThrow();
  await expect(
    watchVideo(runner, brand.id, "fixture", {
      download: async (_, p) => {
        dir = dirname(p);
        await writeFile(p, "bad");
      },
    }),
  ).rejects.toThrow();
  await expect(access(dir)).rejects.toThrow();
  const styles = await listBrandStyles(db, brand.id);
  const item = {
    source: "instagram" as const,
    sourceItemId: "511",
    title: "Rural maps",
    url: "https://example.org",
    stats: {},
    summary: JSON.stringify(result),
  };
  const brief = await writeFormatBrief(runner, { brand, styles, item });
  await writeScript(runner, {
    brand,
    style: styles.find((s) => s.slug === brief.styleSlug)!,
    brief,
    topic: "Rural maps",
    angle: "Offline navigation",
    lead: item,
    lessons: [],
  });
  const runs = (
    await db.query<{ role: string; input: unknown }>("SELECT role,input,output FROM agent_runs")
  ).rows;
  expect(JSON.stringify(runs)).not.toContain(transcript);
  expect(JSON.stringify(runs.find((r) => r.role === "writer")!.input)).not.toContain(
    "hookFirstTwoSeconds",
  );
});

it("keeps earlier pages and honors X absolute reset even when the next page would be billable", async () => {
  const send = vi.fn(async () => ({
    ...(await fixture("x0")),
    headers: {
      "x-rate-limit-remaining": "0",
      "x-rate-limit-reset": String(+clock.now() / 1000 + 91),
    },
  }));
  const source = xPosts(metered({ get: send, post: send }, deps(), "paged-x", 10), "fixture");
  const poll = () => pollSource(deps(), brand, source);
  const first = await poll();
  expect(first.report).toMatchObject({
    status: "failed",
    errorCategory: "rate_limited",
    itemsRead: 1,
  });
  clock.advance(90000);
  expect((await poll()).report.status).toBe("skipped_breaker_open");
  expect(send).toHaveBeenCalledTimes(1);
  clock.advance(1000);
  await poll();
  expect(send).toHaveBeenCalledTimes(2);
  clock.advance(HOUR);
});

it("reads 4500 Graph rows in 90 pages without fetching any public video", async () => {
  const sample = {
    media_type: "VIDEO",
    timestamp: 1797790976,
    permalink: "https://www.instagram.com/reel/sample/",
  };
  let next = 0;
  const get = vi.fn(() =>
    Promise.resolve({
      status: 200,
      body: JSON.stringify({
        business_discovery: {
          id: "82",
          media: {
            data: Array.from({ length: 50 }, () => ({ ...sample, id: String(++next) })),
            paging: { cursors: { after: String(next) } },
          },
        },
      }),
    }),
  );
  const source = graphInstagram(deps(), () => Promise.resolve({ node: "444", get }));
  const media = new Map<string, string>();
  const full = {
    ...brand,
    profile: {
      ...brand.profile,
      sources: {
        ...brand.profile.sources,
        instagramAccounts: Array.from({ length: 45 }, (_, i) => "public" + i),
        instagramHashtags: [],
        watchMediaIds: [],
      },
    },
  };
  const result = await source.poll(full, media);
  expect(result).toHaveLength(4500);
  expect(get).toHaveBeenCalledTimes(90);
  expect(media.size).toBe(0);
});
