import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { offends } from "./support/state-scan";

/**
 * "No code outside the state machine may change a video's state."
 *
 * The database trigger enforces this at run time. This test enforces it at
 * review time: it reads every source file in the repo and fails if anything
 * but the state writer tries to write the state columns or to pose as it.
 */

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The only files allowed to match. Paths are relative to the repo root. */
const ALLOWED = new Set([
  "packages/db/src/video-state.ts",
  "packages/db/migrations/0001_init.sql",
  "packages/db/migrations/0005_review_gate.sql",
  "packages/db/migrations/0008_cleared_package.sql",
  // These tests name the forbidden patterns in order to prove they fail.
  "packages/db/test/state-writer-only.test.ts",
  "packages/db/test/video-state.test.ts",
  "packages/db/test/schema.test.ts",
  "packages/db/test/db.verify.test.ts",
  "packages/db/test/db.verify2.test.ts",
  "packages/db/test/db-guards-audit.verify3.test.ts",
  "packages/workflows/test/footage-and-review-audit.verify4.test.ts",
  "packages/db/test/support/state-scan.ts",
]);

// Hidden folders are never our source. Agent worktrees under .claude hold whole
// copies of the repo, which would otherwise be reported as offenders.
const SKIP_DIRS = new Set(["node_modules", "dist", "out", "coverage"]);
const skipped = (name: string) => name.startsWith(".") || SKIP_DIRS.has(name);
const SOURCE_FILE = /\.(ts|tsx|mts|cts|js|mjs|cjs|sql)$/;

async function sourceFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (skipped(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sourceFiles(path)));
    else if (SOURCE_FILE.test(entry.name)) out.push(path);
  }
  return out;
}

describe("video state writes", () => {
  it("happen only in the state writer", async () => {
    const files = await sourceFiles(REPO_ROOT);
    // If the walk found nothing, the test would pass for the wrong reason.
    expect(files.length).toBeGreaterThan(10);

    const offences: string[] = [];
    for (const file of files) {
      const path = relative(REPO_ROOT, file);
      if (ALLOWED.has(path)) continue;
      const text = await readFile(file, "utf8");
      for (const name of offends(text)) offences.push(`${path}: ${name}`);
    }
    expect(offences).toEqual([]);
  });

  it("would catch an offender, however the SQL is spelled", () => {
    const samples = [
      "await db.query(`UPDATE videos SET state = 'published' WHERE id = $1`)",
      "UPDATE videos\n   SET updated_at = now(),\n       rework_count = 0\n WHERE id = $1",
      "UPDATE videos SET review_on_file = true WHERE id = $1",
      "UPDATE public.videos SET state = 'published'",
      "UPDATE ONLY videos SET state = 'published'",
      'UPDATE "videos" SET "state" = \'published\'',
      "UPDATE videos SET (state, updated_at) = ('published', now())",
      "INSERT INTO videos (brand_id, topic, state) VALUES ($1, $2, 'reviewed')",
      "INSERT INTO public.videos (brand_id, topic, state) VALUES ($1, $2, 'reviewed')",
      "MERGE INTO videos v USING incoming i ON v.id = i.id WHEN MATCHED THEN UPDATE SET state = i.state",
      "SELECT set_config('studio.state_writer', 'state-machine', true)",
    ];
    for (const sample of samples) expect(offends(sample), sample).not.toEqual([]);

    const harmless = [
      "UPDATE videos SET flagged = true WHERE id = $1",
      "UPDATE videos SET state_detail = 'note' WHERE id = $1",
      "SELECT state FROM videos WHERE brand_id = $1 AND state = 'scheduled'",
      "UPDATE publications SET status = 'published' WHERE video_id = $1",
      "INSERT INTO videos (brand_id, topic) VALUES ($1, $2)",
    ];
    for (const sample of harmless) expect(offends(sample), sample).toEqual([]);
  });
});
