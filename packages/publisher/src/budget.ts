import { MINUTE } from "@studio/core";
import { quotaUsed, type Account, type Budget, type Queryable } from "@studio/db";
import type { Context } from "./contracts";

// https://developers.google.com/youtube/v3/determine_quota_cost
export const costs = {
  "videos.insert": 1,
  "videos.update": 50,
  "thumbnails.set": 50,
  "videos.list": 1,
  "channels.list": 1,
  "playlistItems.list": 1,
};
const visibilityUnits = costs["videos.update"] + 2 * costs["videos.list"];
export const normalUnits = costs["thumbnails.set"] + visibilityUnits;

/** Isolate simulated spend from the real project and account windows. */
export function budget(c: Context, a: Account): Budget {
  const youtube = a.platform === "youtube";
  return {
    scope: youtube ? "youtube_project" : "instagram_account",
    id: (c.mode === "live" ? "" : "dry:") + (youtube ? c.project : a.id),
  };
}

/** Count outstanding reservations as well as actual receipts. */
export async function remaining(
  c: Context,
  db: Queryable,
  a: Account,
  slot: Date,
  exclude?: string,
  dispatch = false,
  uploaded = false,
) {
  if (a.platform === "instagram") {
    // Inserting an earlier post must also leave enough headroom at each later booking.
    const { rows } = await db.query<{ peak: number }>(
      `WITH bookings AS (
         SELECT slot_at AS at, 1 AS units
         FROM publications
         WHERE mode = $1 AND account_id = $2 AND id IS DISTINCT FROM $3::uuid
           AND status IN ('scheduled', 'publishing', 'uploaded')
           AND slot_at > $4::timestamptz - interval '24 hours'
           AND slot_at < $4::timestamptz + interval '24 hours'
         UNION ALL
         SELECT at, units
         FROM quota_ledger
         WHERE scope = 'instagram_account' AND scope_id = $5
           AND at > $4::timestamptz - interval '24 hours' AND at <= $4
       ), windows AS (
         SELECT $4::timestamptz AS ending
         UNION
         SELECT at
         FROM bookings
         WHERE at > $4
       )
       SELECT max((SELECT coalesce(sum(units), 0)
       FROM bookings
       WHERE at > ending - interval '24 hours' AND at <= ending)) AS peak
       FROM windows`,
      [c.mode, a.id, exclude ?? null, slot, budget(c, a).id],
    );
    const limit = typeof a.health.limit === "number" ? a.health.limit : c.posts;
    return limit - rows[0]!.peak;
  }
  const at = dispatch ? slot : new Date(Math.max(+c.clock.now(), +slot - 30 * MINUTE));
  const used = await quotaUsed(db, budget(c, a), at);
  const { rows } = await db.query<{ n: number; pending: number }>(
    `SELECT count(*) FILTER (WHERE private_id IS NULL) AS n, count(*) FILTER (WHERE private_id IS NOT NULL) AS pending
     FROM publications
     WHERE mode = $1 AND platform = 'youtube' AND id IS DISTINCT FROM $2::uuid
       AND status IN ('scheduled', 'publishing', 'uploaded') AND project = $3
       AND ((slot_at - interval '30 minutes') AT TIME ZONE 'America/Los_Angeles')::date =
       ($4::timestamptz AT TIME ZONE 'America/Los_Angeles')::date`,
    [c.mode, exclude ?? null, c.project, at],
  );
  const { n, pending } = rows[0]!;
  const units = c.units - used.units - n * normalUnits - pending * visibilityUnits;
  if (uploaded) return Math.floor(units / visibilityUnits);
  return Math.min(c.uploads - used.uploads - n, Math.floor(units / normalUnits));
}
