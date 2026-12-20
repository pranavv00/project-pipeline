import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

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
  // These tests name the forbidden patterns in order to prove they fail.
  "packages/db/test/state-writer-only.test.ts",
  "packages/db/test/video-state.test.ts",
  "packages/db/test/schema.test.ts",
]);

// Hidden folders are never our source. Agent worktrees under .claude hold whole
// copies of the repo, which would otherwise be reported as offenders.
const SKIP_DIRS = new Set(["node_modules", "dist", "out", "coverage"]);
const skipped = (name: string) => name.startsWith(".") || SKIP_DIRS.has(name);
const SOURCE_FILE = /\.(ts|tsx|mts|cts|js|mjs|cjs|sql)$/;

const STATE_COLUMNS = "(?:state|held_from|hold_reason|rework_count)";
const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  {
    name: "UPDATE of a video state column",
    pattern: new RegExp(`update\\s+videos\\b[^;]*?\\bset\\b[^;]*?\\b${STATE_COLUMNS}\\s*=`, "is"),
  },
  {
    name: "INSERT into videos that names a state column",
    pattern: new RegExp(`insert\\s+into\\s+videos\\s*\\([^)]*\\b${STATE_COLUMNS}\\b[^)]*\\)`, "is"),
  },
  { name: "posing as the state writer", pattern: /studio\.state_writer/ },
];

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
      for (const { name, pattern } of FORBIDDEN) {
        if (pattern.test(text)) offences.push(`${path}: ${name}`);
      }
    }
    expect(offences).toEqual([]);
  });

  it("would catch an offender", () => {
    const samples = [
      "await db.query(`UPDATE videos SET state = 'published' WHERE id = $1`)",
      "UPDATE videos\n   SET updated_at = now(),\n       rework_count = 0\n WHERE id = $1",
      "INSERT INTO videos (brand_id, topic, state) VALUES ($1, $2, 'reviewed')",
      "SELECT set_config('studio.state_writer', 'state-machine', true)",
    ];
    for (const sample of samples) {
      expect(FORBIDDEN.some(({ pattern }) => pattern.test(sample))).toBe(true);
    }
    const harmless = [
      "UPDATE videos SET flagged = true WHERE id = $1",
      "SELECT state FROM videos WHERE brand_id = $1 AND state = 'scheduled'",
      "UPDATE publications SET status = 'published' WHERE video_id = $1",
    ];
    for (const sample of harmless) {
      expect(FORBIDDEN.some(({ pattern }) => pattern.test(sample))).toBe(false);
    }
  });
});
