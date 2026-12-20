import type { Queryable } from "./client";

export interface Budget {
  scope: "youtube_project" | "instagram_account";
  id: string;
}

/** Replaying a spend receipt never increases the total. */
export async function recordSpend(
  db: Queryable,
  b: Budget,
  kind: string,
  ref: string,
  units: number,
  at: Date,
) {
  await db.query(
    `INSERT INTO quota_ledger (scope, scope_id, kind, ref, units, at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING`,
    [b.scope, b.id, kind, ref, units, at],
  );
}

/** Pacific civil days include DST changes. Instagram uses a moving 24 hours. */
export async function quotaUsed(db: Queryable, b: Budget, at: Date) {
  return (
    await db.query<{ uploads: number; units: number }>(
      `SELECT
         coalesce(sum(units) FILTER (WHERE kind = 'videos.insert'), 0) AS uploads,
         coalesce(sum(units) FILTER (WHERE kind <> 'videos.insert'), 0) AS units
       FROM quota_ledger
       WHERE scope = $1 AND scope_id = $2
         AND CASE WHEN scope = 'youtube_project'
         THEN (at AT TIME ZONE 'America/Los_Angeles')::date =
         ($3::timestamptz AT TIME ZONE 'America/Los_Angeles')::date
         ELSE at > $3::timestamptz - interval '24 hours' AND at <= $3::timestamptz END`,
      [b.scope, b.id, at],
    )
  ).rows[0]!;
}
