import { mkdtemp, rm, writeFile, chmod, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ManualClock, createLogger, type SourceItem } from "@studio/core";
import { getBrandBySlug, type Brand, type Db } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { expect, it, vi, beforeAll, afterAll } from "vitest";
import {
  collectors,
  Limited,
  publicVideo,
  runScout,
  FakeEmbedder,
  watchPublic,
  Unconfigured,
} from "../src/scout";
import { burner, WorkerFailure, workerValue } from "../src/scout/collectors/process";

const clock = new ManualClock("2026-12-21T05:00:00Z");
let db: Db, brand: Brand, dir: string;
const env = { COLLECTORS_ENABLED: "true" };
const post: SourceItem = {
  source: "rss",
  sourceItemId: "x:100",
  url: "https://x.com/sample/status/100",
  title: "New solar panels",
  stats: { views: 112 },
};
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "collector-test-"));
  db = await createTestDb();
  brand = (await getBrandBySlug(db, "demo"))!;
  brand.profile.collectors = { instagram: true, video: true, x: true, linkedin: true };
  brand.profile.sources.queries = ["solar", "science"];
  brand.profile.sources.instagramAccounts = ["example"];
  brand.profile.sources.instagramHashtags = ["solar"];
});
afterAll(async () => {
  await db.close();
  await rm(dir, { force: true, recursive: true });
});

it("rejects arbitrary hosts and strips tracking before dispatch", () => {
  for (const url of [
    "http://youtube.com/shorts/abcdefghijk",
    "https://user:pass@x.com/a/status/1",
    "file:///etc/passwd",
    "https://youtube.com.evil/shorts/abcdefghijk",
    "https://www.linkedin.com:8080/posts/123",
  ])
    expect(publicVideo(url)).toBeUndefined();
  expect(publicVideo("https://youtube.com/shorts/abcdefghijk?secret=s")).toBe(
    "https://www.youtube.com/watch?v=abcdefghijk",
  );
  expect(publicVideo("https://twitter.com/i/web/status/42")).toBe("https://x.com/i/web/status/42");
  expect(publicVideo("https://www.linkedin.com/feed/update/urn:li:activity:123")).toBeTruthy();
});

it("runs no collector on a fresh demo seed with an empty environment or either switch alone", async () => {
  const seeded = (await getBrandBySlug(db, "demo"))!;
  expect(Object.values(seeded.profile.collectors ?? {}).some(Boolean)).toBe(false);
  const dispatch = vi.fn(() => Promise.resolve([]));
  for (const [settings, profile] of [
    [{}, seeded],
    [env, seeded],
    [{}, brand],
  ] as const) {
    const service = collectors({ db, clock }, settings, dispatch, dir);
    expect(service.sources.some((source) => source.isConfigured(profile))).toBe(false);
    for (const kind of ["video", "instagram", "x", "linkedin"] as const)
      await expect(service.run(kind, profile, "https://youtu.be/abcdefghijk")).rejects.toThrow(
        Unconfigured,
      );
  }
  expect(dispatch).not.toHaveBeenCalled();
});

it("keeps logged-out Instagram disabled despite both opt-ins after the recorded 401", async () => {
  const dispatch = vi.fn(() => Promise.resolve([]));
  const service = collectors({ db, clock }, env, dispatch, dir);
  expect(service.sources.find((s) => s.kind === "instagram")?.isConfigured(brand)).toBe(false);
  for (const target of ["nasa", "natgeo", "#solar"])
    await expect(service.run("instagram", brand, target)).rejects.toThrow(
      "require login (HTTP 401)",
    );
  expect(dispatch).not.toHaveBeenCalled();
});

it("requires both switches and private external burner files", async () => {
  const dispatch = vi.fn(() => Promise.resolve([]));
  const off = collectors({ db, clock }, {}, dispatch, dir);
  expect(off.sources).toHaveLength(0);
  await expect(off.run("instagram", brand, "example")).rejects.toThrow(Unconfigured);
  const service = collectors({ db, clock }, env, dispatch, dir);
  expect(service.reason("video", { ...brand, profile: { ...brand.profile, collectors: {} } })).toBe(
    "disabled for brand",
  );
  for (const kind of ["x", "linkedin"] as const)
    await expect(service.run(kind, brand, "example")).rejects.toThrow("BURNER_SESSION");
  expect(dispatch).not.toHaveBeenCalled();
  const file = join(dir, "private");
  await writeFile(file, "{}", { mode: 0o600 });
  expect(burner(file)).toBeTruthy();
  await symlink(file, file + ".link");
  expect(burner(file + ".link")).toBeUndefined();
  await chmod(file, 0o644);
  expect(burner(file)).toBeUndefined();
  expect(burner(import.meta.filename)).toBeUndefined();
});

it("deduplicates official posts, retains counts, reserves watches and replays without another analysis", async () => {
  const dispatch = vi.fn(() =>
    Promise.resolve([
      post,
      {
        ...post,
        sourceItemId: "x:101",
        title: "A new language model",
        url: "https://x.com/example/status/101",
      },
    ]),
  );
  const session = join(dir, "stub");
  await writeFile(session, "{}", { mode: 0o600 });
  const service = collectors({ db, clock }, { ...env, X_BURNER_SESSION: session }, dispatch, dir);
  const official = service.withOfficial([
    {
      kind: "x",
      isConfigured: () => true,
      poll: () =>
        Promise.resolve([
          { ...post, sourceItemId: "x:other", url: "https://twitter.com/sample/status/100?ref=a" },
        ]),
    },
  ]);
  const report = await runScout(
    {
      db,
      clock,
      log: createLogger(() => {}),
      embedder: new FakeEmbedder(),
      sources: [...official, service.sources.find((s) => s.kind === "x")!],
    },
    brand,
  );
  expect(dispatch.mock.calls).toHaveLength(2);
  expect(report.sources[1]).toMatchObject({ tier: "collector", itemsRead: 1, newItems: 1 });
  expect(report.ranked.find((c) => c.item.sourceItemId === "x:101")?.item.stats.views).toBe(112);
  const analyze = vi.fn(
    () =>
      ({
        hookFirstTwoSeconds: "question",
        beats: ["hook"],
        visual: "mixed",
        captions: "none",
        action: "none",
        likelyDriver: "utility",
        seconds: 10,
        cutsPerMinute: 6,
        wordsPerMinute: 100,
      }) as const,
  );
  for (const replay of [false, false, true])
    await watchPublic(
      { db, clock },
      brand,
      "2026-12-21",
      report.sources,
      service,
      () => Promise.resolve({ ...analyze(), beats: ["hook"] as ["hook"] }),
      replay,
    );
  expect(analyze).toHaveBeenCalledTimes(2);
  expect(report.sources.map((s) => s.watched)).toEqual([1, 1]);
  await expect(service.run("x", brand, "example")).rejects.toThrow(Limited);
  expect(dispatch).toHaveBeenCalledTimes(2);
});

it("backs off immediately on the recorded YouTube media refusal", async () => {
  const dispatch = vi.fn(() => Promise.resolve(workerValue({ error: "media refused" }) as number));
  const service = collectors({ db, clock }, env, dispatch, dir);
  for (const id of ["E-LHnS-93Do", "3i9-lTXrmro"])
    await expect(service.run("video", brand, "https://youtube.com/shorts/" + id)).rejects.toThrow(
      Limited,
    );
  expect(await service.cooldown("video", brand)).toEqual(new Date(+clock.now() + 900000));
  expect(dispatch).toHaveBeenCalledTimes(1);
  clock.advance(900000);
});

it("stops on the first challenge and remembers the block across instances", async () => {
  const dispatch = vi.fn(() => Promise.reject(new WorkerFailure("HTTP 429")));
  for (let i = 0; i < 2; i++) {
    const service = collectors({ db, clock }, env, dispatch, dir);
    await expect(service.run("video", brand, "https://youtu.be/abcdefghijk")).rejects.toThrow(
      Limited,
    );
    expect((await service.status("video", brand))?.result).toBe("HTTP 429");
  }
  expect(dispatch).toHaveBeenCalledTimes(1);
});

it("preserves error-only responses without exposing arbitrary diagnostics", () => {
  expect(() => workerValue({ error: "login or challenge" })).toThrow("login or challenge");
  expect(() => workerValue({ error: "HTTP 403" })).toThrow("HTTP 403");
  expect(() => workerValue({ error: "secret token" })).toThrow("worker failed");
  expect(() => workerValue({ value: 1, error: "HTTP 403" })).toThrow();
  expect(workerValue({ value: 2 })).toBe(2);
});
