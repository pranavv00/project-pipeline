import type { Queryable } from "./client";

/** Missing or malformed switch values fail closed. */
export async function publishingPaused(db: Queryable) {
  return (
    (await db.query("SELECT value FROM system_flags WHERE key = 'publishing_paused'")).rows[0]
      ?.value !== false
  );
}

/** Flip the global switch without rewriting any publication. */
export async function setPublishingPaused(db: Queryable, paused: boolean, at: Date) {
  await db.query(
    `INSERT INTO system_flags (key, value, updated_at)
     VALUES ('publishing_paused', $1::jsonb, $2)
     ON CONFLICT (key) DO UPDATE
     SET value = excluded.value, updated_at = excluded.updated_at`,
    [JSON.stringify(paused), at],
  );
}

/** Keep simulated worker liveness separate from the live dashboard record. */
export async function publisherHeartbeat(db: Queryable, mode: "dry_run" | "live", at: Date) {
  await db.query(
    `INSERT INTO system_flags (key, value, updated_at)
     VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE
     SET value = excluded.value, updated_at = excluded.updated_at`,
    ["publisher_heartbeat:" + mode, JSON.stringify(at.toISOString()), at],
  );
}
