import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { ManualClock } from "@studio/core";
import { createTestDb } from "@studio/db/testing";
import { createRuntime } from "@studio/workflows/runtime";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each(["studio-prod", undefined])(
  "checks slot moves against the worker's quota project (%s)",
  async (project) => {
    vi.stubEnv("GOOGLE_PROJECT_ID", project);
    vi.stubEnv("STUDIO_OBJECT_DIR", join(tmpdir(), "studio-project-test"));
    vi.stubEnv("PUBLISH_MODE", "dry_run");
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("S3_ENDPOINT", undefined);
    const db = await createTestDb();
    try {
      const clock = new ManualClock("2026-12-21T08:00:00Z");
      const worker = await createRuntime(process.env, { db, clock });
      const { publisher } = await import("../src/runtime");
      const dashboard = publisher({ db, clock, mode: "dry_run", sources: "fixture" });
      expect(dashboard.project).toBe(project ?? "default");
      expect(dashboard.project).toBe(worker.publishing.project);
    } finally {
      await db.close();
    }
  },
);
