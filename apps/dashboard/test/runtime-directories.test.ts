import type * as Database from "@studio/db";
import type * as Storage from "@studio/storage";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { openDb } from "@studio/db";
import { openObjectStore } from "@studio/storage";
import { createLogger } from "@studio/core";
import { createRuntime } from "@studio/workflows/runtime";

// Observe the paths at the driver boundaries without opening the operator's database.
// https://vitest.dev/api/vi.html#vi-mock
vi.mock("@studio/db", async (original) => ({
  ...(await original<typeof Database>()),
  openDb: vi.fn(() => ({ query: () => ({ rows: [] }), close: vi.fn() })),
  migrate: vi.fn(),
  seedDemo: vi.fn(),
}));
vi.mock("@studio/storage", async (original) => {
  const storage = await original<typeof Storage>();
  return { ...storage, openObjectStore: vi.fn(storage.openObjectStore) };
});

afterEach(() => {
  delete (globalThis as { studioDb?: unknown }).studioDb;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.resetModules();
});

it.each([
  [undefined, undefined],
  ["local/db", undefined],
  [undefined, "local/media"],
  ["/tmp/studio-db", "/tmp/studio-media"],
])("shares database %s and objects %s across CLI, worker and dashboard", async (db, objects) => {
  const root = resolve(import.meta.dirname, "../../..");
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
  const env = { STUDIO_EMBEDDED_DIR: db, STUDIO_OBJECT_DIR: objects };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.stubEnv("DATABASE_URL", undefined);
  vi.stubEnv("S3_ENDPOINT", undefined);
  vi.stubEnv("PUBLISH_MODE", "dry_run");

  // CLI injects its logger, worker takes the default.
  await (await createRuntime(env, { log: createLogger() })).close();
  await (await createRuntime(env)).close();
  cwd.mockReturnValue(resolve(root, "apps/dashboard"));
  const dashboard = await import("../src/runtime");
  const rt = await dashboard.runtime();
  dashboard.mediaStore();
  dashboard.publisher(rt);

  const embeddedDir = resolve(root, db ?? ".studio/pglite");
  const objectDir = resolve(root, objects ?? ".studio/objects");
  expect(vi.mocked(openDb).mock.calls.map(([options]) => options.embeddedDir)).toEqual([
    embeddedDir,
    embeddedDir,
    embeddedDir,
  ]);
  expect(vi.mocked(openObjectStore).mock.calls.map(([, dir]) => dir)).toEqual([
    objectDir,
    objectDir,
    objectDir,
    objectDir,
  ]);
});
