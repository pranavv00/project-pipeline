import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runAsOwner, type Db } from "./client";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));

/** Any fixed number. It keeps two processes from migrating at the same time. */
const MIGRATION_LOCK = 727_274;

/**
 * Applies every migration that has not run yet, in file-name order, each in
 * its own transaction. Safe to call on every start. Returns what it applied.
 */
export async function migrate(db: Db, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  const files = (await readdir(dir)).filter((name) => /^\d{4}_[\w-]+\.sql$/.test(name)).sort();
  return runAsOwner(db, async (owner) => {
    await owner.exec(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         version text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );

    const applied: string[] = [];
    for (const file of files) {
      const sql = await readFile(join(dir, file), "utf8");
      const ran = await owner.transaction(async (tx) => {
        await tx.query("SELECT pg_advisory_xact_lock($1)", [MIGRATION_LOCK]);
        const seen = await tx.query("SELECT 1 FROM schema_migrations WHERE version = $1", [file]);
        if (seen.rows.length > 0) return false;
        await tx.exec(sql);
        await tx.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
        return true;
      });
      if (ran) applied.push(file);
    }
    return applied;
  });
}
