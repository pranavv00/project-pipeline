import { spawn } from "node:child_process";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOUR, ManualClock, createLogger, type SourceItem, type SourceKind } from "@studio/core";
import { getBrandBySlug, loadBreaker, saveBreaker, type Brand, type Db } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { expect, it, vi, beforeAll, afterAll } from "vitest";
import {
  collectors,
  COOLDOWN_MS,
  Limited,
  pollSource,
  publicVideo,
  runScout,
  FakeEmbedder,
  watchPublic,
  Unconfigured,
} from "../src/scout";
import {
  burner,
  cleanupStale,
  worker,
  WorkerFailure,
  workerValue,
} from "../src/scout/collectors/process";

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

it("validates targets for linkedin and x before quota or dispatch", async () => {
  const session = join(dir, "validate-stub");
  await writeFile(session, "{}", { mode: 0o600 });
  const dispatch = vi.fn(() => Promise.resolve([]));
  const service = collectors(
    { db, clock },
    { ...env, X_BURNER_SESSION: session, LINKEDIN_BURNER_SESSION: session },
    dispatch,
    dir,
  );
  for (const bad of ["../../in/someone", "-flag", "a/b", "a?b", "a b", ""]) {
    await expect(service.run("linkedin", brand, bad)).rejects.toThrow(WorkerFailure);
  }
  for (const bad of ["@notanumber", "@", "", "   ", " spaced ", "bad\nquery", "a".repeat(501)]) {
    await expect(service.run("x", brand, bad)).rejects.toThrow(WorkerFailure);
  }
  expect(dispatch).not.toHaveBeenCalled();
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

it("keeps collector challenges and failures separate from the official source breaker", async () => {
  const localClock = new ManualClock("2026-12-25T05:00:00Z");
  const session = join(dir, "iso-stub");
  await writeFile(session, "{}", { mode: 0o600 });
  const isoBrand: Brand = {
    ...brand,
    profile: {
      ...brand.profile,
      collectors: { ...brand.profile.collectors, x: true, linkedin: true },
      sources: { ...brand.profile.sources, queries: ["solar"], linkedinCompanies: ["example"] },
    },
  };
  await db.query("DELETE FROM scout_breakers WHERE brand_id=$1", [brand.id]);
  await db.query("DELETE FROM research_windows WHERE bucket LIKE $1", ["collector:%:" + brand.id]);

  // 1. A collector challenge opens collector:x for 24h while official x stays closed and polled.
  const challengeDispatch = vi.fn(() => Promise.reject(new WorkerFailure("HTTP 429")));
  const challengeService = collectors(
    { db, clock: localClock },
    { ...env, X_BURNER_SESSION: session },
    challengeDispatch,
    dir,
  );
  const officialPoll = vi.fn(() =>
    Promise.resolve([
      { ...post, sourceItemId: "x:official-1", url: "https://x.com/example/status/200" },
    ]),
  );
  const officialX = challengeService.withOfficial([
    { kind: "x", isConfigured: () => true, poll: officialPoll },
  ]);
  const collectorX = challengeService.sources.find((s) => s.kind === "x")!;
  const scoutDeps = () => ({
    db,
    clock: localClock,
    log: createLogger(() => {}),
    embedder: new FakeEmbedder(),
    sources: [...officialX, collectorX],
  });
  const first = await runScout(scoutDeps(), isoBrand);
  expect(first.sources.map((s) => s.status)).toEqual(["ok", "failed"]);
  expect(await loadBreaker(db, brand.id, "x" as SourceKind)).toEqual({
    failures: 0,
    retryAt: null,
  });
  expect((await loadBreaker(db, brand.id, "collector:x" as SourceKind)).retryAt).toEqual(
    new Date(+localClock.now() + 24 * HOUR),
  );
  const second = await runScout(scoutDeps(), isoBrand);
  expect(second.sources.map((s) => s.status)).toEqual(["ok", "skipped_breaker_open"]);
  expect(officialPoll).toHaveBeenCalledTimes(2);
  expect(challengeDispatch).toHaveBeenCalledTimes(1);

  // 2. Three ordinary collector failures open collector:linkedin (not two),
  // leave official linkedin closed, and a real collector half-open trial recovers cleanly.
  await db.query("DELETE FROM scout_breakers WHERE brand_id=$1", [brand.id]);
  await db.query("DELETE FROM research_windows WHERE bucket LIKE $1", ["collector:%:" + brand.id]);
  const officialLiPoll = vi.fn(() => Promise.resolve([]));
  const officialLi = challengeService.withOfficial([
    { kind: "linkedin", isConfigured: () => true, poll: officialLiPoll },
  ]);
  const failingCollectorLi = {
    kind: "linkedin" as const,
    tier: "collector" as const,
    isConfigured: () => true,
    poll: vi.fn(() => Promise.reject(new Error("offline"))),
  };
  const liFailDeps = () => ({
    db,
    clock: localClock,
    log: createLogger(() => {}),
    embedder: new FakeEmbedder(),
    sources: [...officialLi, failingCollectorLi],
  });
  for (let i = 0; i < 2; i++) {
    const r = await runScout(liFailDeps(), isoBrand);
    expect(r.sources.map((s) => s.status)).toEqual(["ok", "failed"]);
    expect(await loadBreaker(db, brand.id, "collector:linkedin" as SourceKind)).toEqual({
      failures: i + 1,
      retryAt: null,
    });
  }
  const third = await runScout(liFailDeps(), isoBrand);
  expect(third.sources.map((s) => s.status)).toEqual(["ok", "failed"]);
  expect((await loadBreaker(db, brand.id, "collector:linkedin" as SourceKind)).retryAt).toEqual(
    new Date(+localClock.now() + COOLDOWN_MS),
  );
  const fourth = await runScout(liFailDeps(), isoBrand);
  expect(fourth.sources.map((s) => s.status)).toEqual(["ok", "skipped_breaker_open"]);
  expect(await loadBreaker(db, brand.id, "linkedin" as SourceKind)).toEqual({
    failures: 0,
    retryAt: null,
  });
  expect(officialLiPoll).toHaveBeenCalledTimes(4);
  expect(failingCollectorLi.poll).toHaveBeenCalledTimes(3);

  // Real collector half-open trial succeeds and resets collector:linkedin instead of rejecting its own reservation.
  localClock.advance(COOLDOWN_MS);
  const liDispatch = vi.fn(() => Promise.resolve([]));
  const liService = collectors(
    { db, clock: localClock },
    { ...env, LINKEDIN_BURNER_SESSION: session },
    liDispatch,
    dir,
  );
  const recovered = await runScout(
    {
      ...liFailDeps(),
      sources: [...officialLi, liService.sources.find((s) => s.kind === "linkedin")!],
    },
    isoBrand,
  );
  expect(recovered.sources.map((s) => s.status)).toEqual(["ok", "ok"]);
  expect(await loadBreaker(db, brand.id, "collector:linkedin" as SourceKind)).toEqual({
    failures: 0,
    retryAt: null,
  });
  const liDeps = () => ({
    db,
    clock: localClock,
    log: createLogger(() => {}),
    embedder: new FakeEmbedder(),
    sources: [...officialLi, liService.sources.find((s) => s.kind === "linkedin")!],
  });

  // Real collector single-failure does not double-count before hitting daily limit.
  localClock.advance(24 * HOUR);
  await db.query("DELETE FROM scout_breakers WHERE brand_id=$1", [brand.id]);
  await db.query("DELETE FROM research_windows WHERE bucket LIKE $1", ["collector:%:" + brand.id]);
  liDispatch.mockClear();
  liDispatch.mockRejectedValueOnce(new WorkerFailure("ConnectionException"));
  const liOnce = await runScout(liDeps(), isoBrand);
  expect(liDispatch).toHaveBeenCalledTimes(1);
  expect(liOnce.sources.map((s) => s.status)).toEqual(["ok", "failed"]);
  expect(await loadBreaker(db, brand.id, "collector:linkedin" as SourceKind)).toEqual({
    failures: 1,
    retryAt: null,
  });
  expect(await loadBreaker(db, brand.id, "linkedin" as SourceKind)).toEqual({
    failures: 0,
    retryAt: null,
  });

  // Second call on the same UTC day hits the 1/day budget and still leaves official linkedin closed.
  const liCapped = await runScout(liDeps(), isoBrand);
  expect(liCapped.sources.map((s) => s.status)).toEqual(["ok", "failed"]);
  expect(liCapped.sources[1]?.errorCategory).toBe("rate_limited");
  expect(await loadBreaker(db, brand.id, "linkedin" as SourceKind)).toEqual({
    failures: 0,
    retryAt: null,
  });

  // 3. An official failure still opens the official breaker as before.
  const failingOfficial = await pollSource(liDeps(), isoBrand, {
    kind: "x",
    isConfigured: () => true,
    poll: () => Promise.reject(new Error("boom")),
  });
  expect(failingOfficial.report.status).toBe("failed");
  expect((await loadBreaker(db, brand.id, "x" as SourceKind)).failures).toBe(1);

  // 4. An existing breaker row for an official source is still honoured and does not block collectors.
  const retryAt = new Date(+localClock.now() + COOLDOWN_MS);
  await saveBreaker(db, brand.id, "x" as SourceKind, { failures: 3, retryAt });
  const existingOfficial = await pollSource(liDeps(), isoBrand, {
    kind: "x",
    isConfigured: () => true,
    poll: () => Promise.resolve([]),
  });
  expect(existingOfficial.report.status).toBe("skipped_breaker_open");
  expect(await loadBreaker(db, brand.id, "x" as SourceKind)).toEqual({ failures: 3, retryAt });
  const collectorStillPolls = await pollSource(
    liDeps(),
    isoBrand,
    challengeService.sources.find((s) => s.kind === "x")!,
  );
  expect(collectorStillPolls.report.status).not.toBe("skipped_breaker_open");
});

it("removes stale job and watch directories on the next run without touching live ones", async () => {
  const baseDir = await mkdtemp(join(tmpdir(), "collector-stale-"));
  const sleeper = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
    stdio: "ignore",
  });
  const shortLived = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  const deadPid = await new Promise<number>((resolve, reject) => {
    shortLived.on("exit", () => resolve(shortLived.pid!));
    shortLived.on("error", reject);
  });
  try {
    const staleJob = join(baseDir, "x", "job-dead");
    const staleWatch = join(baseDir, "studio-watch-dead");
    const legacyStale = join(baseDir, "video", "job-legacy");
    const freshNoOwner = join(baseDir, "video", "job-starting");
    const liveJob = join(baseDir, "x", "job-live");
    const liveWatch = join(baseDir, "studio-watch-live");
    const realTarget = join(baseDir, "keep-me");
    const linkJob = join(baseDir, "x", "job-link");
    for (const p of [
      staleJob,
      staleWatch,
      legacyStale,
      freshNoOwner,
      liveJob,
      liveWatch,
      realTarget,
    ])
      await mkdir(p, { recursive: true, mode: 0o700 });
    await writeFile(join(staleJob, "owner.pid"), String(deadPid), { mode: 0o600 });
    await writeFile(join(staleJob, "research.db"), "burner", { mode: 0o600 });
    await writeFile(join(staleWatch, "owner.pid"), String(deadPid), { mode: 0o600 });
    await writeFile(join(staleWatch, "clip.mp4"), "clip", { mode: 0o600 });
    await writeFile(join(liveJob, "owner.pid"), String(sleeper.pid!), { mode: 0o600 });
    await writeFile(join(liveWatch, "owner.pid"), String(sleeper.pid!), { mode: 0o600 });
    const oldTime = new Date(Date.now() - 120_000);
    await utimes(legacyStale, oldTime, oldTime);
    await symlink(realTarget, linkJob);

    await cleanupStale(baseDir);

    await expect(access(staleJob)).rejects.toThrow();
    await expect(access(staleWatch)).rejects.toThrow();
    await expect(access(legacyStale)).rejects.toThrow();
    await expect(access(freshNoOwner)).resolves.toBeUndefined();
    await expect(access(liveJob)).resolves.toBeUndefined();
    await expect(access(liveWatch)).resolves.toBeUndefined();
    await expect(access(realTarget)).resolves.toBeUndefined();
    await expect(access(linkJob)).resolves.toBeUndefined();

    // Verify worker() itself sweeps stale directories before running.
    await mkdir(staleJob, { recursive: true, mode: 0o700 });
    await writeFile(join(staleJob, "owner.pid"), String(deadPid), { mode: 0o600 });
    const result = await worker({ kind: "x", target: "solar" }, undefined, {
      baseDir,
      command: process.execPath,
      args: ["-e", "process.stdout.write(JSON.stringify({ value: [] }))"],
    });
    expect(result).toEqual([]);
    await expect(access(staleJob)).rejects.toThrow();
    await expect(access(liveJob)).resolves.toBeUndefined();
  } finally {
    sleeper.kill("SIGKILL");
    await rm(baseDir, { recursive: true, force: true });
  }
});

it.each(["SIGTERM", "SIGINT"] as const)(
  "kills the detached child group and removes the job directory on %s",
  async (signal) => {
    const baseDir = await mkdtemp(join(tmpdir(), "collector-sig-"));
    const infoFile = join(baseDir, "pids.json");
    const processModule = new URL("../src/scout/collectors/process.ts", import.meta.url).pathname;
    const childScript = `
      const { spawn } = require("node:child_process");
      const { writeFileSync } = require("node:fs");
      const grand = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore" });
      writeFileSync(${JSON.stringify(infoFile)}, JSON.stringify({
        childPid: process.pid,
        grandPid: grand.pid,
        cwd: process.cwd(),
      }));
      process.stdout.write("READY\\n");
      setTimeout(() => {}, 30000);
    `;
    const parentScript = `
      import { worker } from ${JSON.stringify(processModule)};
      await worker(
        { kind: "x", target: "solar" },
        undefined,
        {
          baseDir: ${JSON.stringify(baseDir)},
          command: process.execPath,
          args: ["-e", ${JSON.stringify(childScript)}],
        },
      );
    `;
    const runner = spawn(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", parentScript],
      {
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stderr = "";
    runner.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    try {
      const deadline = Date.now() + 5000;
      let info: { childPid: number; grandPid: number; cwd: string } | undefined;
      while (Date.now() < deadline && !info) {
        try {
          info = JSON.parse(await readFile(infoFile, "utf8")) as typeof info;
        } catch {
          await new Promise((r) => setTimeout(r, 25));
        }
      }
      expect(info, stderr).toBeDefined();
      await expect(access(info!.cwd)).resolves.toBeUndefined();

      runner.kill(signal);
      await new Promise<void>((resolve) => runner.on("close", () => resolve()));

      await expect(access(info!.cwd)).rejects.toThrow();
      const dead = async (pid: number) => {
        const until = Date.now() + 2000;
        while (Date.now() < until) {
          try {
            process.kill(pid, 0);
            await new Promise((r) => setTimeout(r, 20));
          } catch (e) {
            if ((e as NodeJS.ErrnoException).code === "ESRCH") return true;
            throw e;
          }
        }
        return false;
      };
      expect(await dead(info!.childPid)).toBe(true);
      expect(await dead(info!.grandPid)).toBe(true);
    } finally {
      runner.kill("SIGKILL");
      await rm(baseDir, { recursive: true, force: true });
    }
  },
);
