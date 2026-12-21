import { type VideoId, type BrandProfile, type Platform } from "@studio/core";
import {
  applyVideoEvent,
  observations,
  metricMedian,
  onCheckpoint,
  type Observation,
  ensureAccount,
  getAccount,
  getBrand,
  getVideo,
  listPublications,
  publication,
  queueTransaction,
  type Db,
  type Publication,
  type Account,
} from "@studio/db";
import { approved, marker, type Context } from "./contracts";
import { storedDigest } from "./digest";
import { remaining } from "./budget";

// Match learning/report.slotAdvice without depending on workflows or parsing its prose.
async function preferredBand(c: Context, tx: Db, a: Account, zone: string) {
  const enabled = await tx.query<{ enabled: boolean }>(
    "SELECT use_result_slots AS enabled FROM brands WHERE id=$1",
    [a.brand_id],
  );
  if (!enabled.rows[0]?.enabled) return;
  const rows = await observations(tx, { brandId: a.brand_id, mode: c.mode }, "7d");
  const groups = new Map<string, Observation[]>();
  const hour = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    hourCycle: "h23",
  });
  const now = c.clock.now();
  for (const row of rows) {
    if (
      row.platform !== a.platform ||
      !onCheckpoint(row) ||
      row.captured > now ||
      row.stats.views === undefined
    )
      continue;
    const key = hour.format(row.published);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const [best, next] = [...groups]
    .filter(([, group]) => group.length >= 10)
    .map(([hour, group]) => ({ hour, n: group.length, median: metricMedian(group, "views")! }))
    .sort((a, b) => b.median - a.median);
  if (best && next && best.median > next.median) return best;
}

interface Slot {
  preferred?: boolean;
  rule?: "configured" | "operator" | "results";
  sample?: number;
  at: Date;
  weekday: number;
}

/** Resolve wall times in the brand zone, skipping times lost to spring DST. */
export async function slots(
  db: Db,
  profile: BrandProfile,
  platform: Platform,
  after: Date,
  preferredHour?: string,
) {
  return (
    await db.query<Slot>(
      `WITH dates AS (
         SELECT ($1::timestamptz AT TIME ZONE $2)::date + n AS day
         FROM generate_series(0, 366) n
       ), local_slots AS (
         SELECT day + (s->>'time')::time AS wall, extract(dow FROM day)::int AS weekday
         FROM dates
         CROSS JOIN jsonb_array_elements($3::jsonb) s
         WHERE s->>'platform' = $4 AND s->'days' @> to_jsonb(extract(dow FROM day)::int)
       )
       SELECT DISTINCT wall AT TIME ZONE $2 AS at, weekday, to_char(wall,'HH24')=$5 AS preferred, wall::date AS day
       FROM local_slots
       WHERE wall AT TIME ZONE $2 > $1 AND (wall AT TIME ZONE $2) AT TIME ZONE $2 = wall
       ORDER BY day,preferred DESC,at`,
      [
        after,
        profile.timezone,
        JSON.stringify(profile.postingSlots),
        platform,
        preferredHour ?? "",
      ],
    )
  ).rows;
}

async function choose(
  c: Context,
  tx: Db,
  a: Account,
  after: Date,
  priority = 0,
  exclude?: string,
  exact?: Date,
): Promise<Slot> {
  const brand = (await getBrand(tx, a.brand_id))!;
  const busy = (
    await tx.query<Publication & { priority: number }>(
      `SELECT p.*, v.priority
       FROM publications p
       JOIN videos v ON v.id = p.video_id
       WHERE account_id = $1 AND status NOT IN ('cancelled', 'failed')
       FOR UPDATE OF p`,
      [a.id],
    )
  ).rows;
  const band = exact ? undefined : await preferredBand(c, tx, a, brand.profile.timezone);
  for (const slot of await slots(tx, brand.profile, a.platform, after, band?.hour)) {
    if (exact && +exact !== +slot.at) continue;
    const occupant = busy.find((p) => +p.slot_at === +slot.at && p.id !== exclude);
    if (occupant) {
      if (
        priority <= occupant.priority ||
        occupant.mode !== c.mode ||
        occupant.status !== "scheduled" ||
        occupant.private_id ||
        occupant.lookup_required ||
        occupant.container_id
      )
        continue;
      if ((await remaining(c, tx, a, slot.at, occupant.id)) < 1) continue;
      const later = await choose(c, tx, a, slot.at, occupant.priority);
      await shift(tx, occupant, later, "displaced", c.clock.now());
    } else if ((await remaining(c, tx, a, slot.at, exclude)) < 1) continue;
    return {
      ...slot,
      rule: exact ? "operator" : slot.preferred ? "results" : "configured",
      sample: slot.preferred ? band?.n : undefined,
    };
  }
  throw new Error("No free slot with quota in the next year");
}

async function shift(
  tx: Db,
  p: Publication,
  slot: Slot,
  reason: Publication["slot_kind"],
  at: Date,
) {
  await tx.query(
    `UPDATE publications
     SET slot_at = $2, weekday = $3, slot_kind = $4,slot_rule=$6,slot_sample=$7, status = 'scheduled',
       status_reason = NULL, container_id = NULL, check_at = NULL, updated_at = $5
     WHERE id = $1`,
    [p.id, slot.at, slot.weekday, reason, at, slot.rule, slot.sample ?? null],
  );
}

/** Schedule both destinations atomically, preserving the first dispatch keys on replay. */
export async function schedule(c: Context, id: VideoId) {
  const reviewed = await approved(c.db, id, c.mode);
  if (!reviewed) throw new Error("Current review required");
  // Missing covers (including legacy bookings) must fail preflight even if a file appears later.
  const cover = (await c.store.head(reviewed.data.thumbnailKey))
    ? await storedDigest(c.store, reviewed.data.thumbnailKey)
    : null;
  const digests = new Map<string, string>();
  for (const { storageKey } of Object.values(reviewed.media)) {
    if (!digests.has(storageKey)) digests.set(storageKey, await storedDigest(c.store, storageKey));
  }
  return queueTransaction(c.db, async (tx) => {
    await tx.query(
      `SELECT id
       FROM videos
       WHERE id = $1
       FOR UPDATE`,
      [id],
    );
    const video = await getVideo(tx, id);
    const pkg = await approved(tx, id, c.mode);
    if (
      !video ||
      !pkg ||
      pkg.id !== reviewed.id ||
      !["reviewed", "scheduled"].includes(video.state)
    )
      throw new Error("Current review required");
    const at = c.clock.now();
    for (const platform of ["youtube", "instagram"] as const) {
      const a = await ensureAccount(tx, video.brandId, platform, c.mode);
      if (a.mode !== c.mode) throw new Error("Account mode mismatch");
      const key = id + ":" + platform;
      const text = platform === "youtube" ? pkg.data.description : pkg.data.caption;
      if (c.mode === "live" && !text.endsWith(marker(key)))
        throw new Error("Reconciliation reference missing from reviewed text");
      const existing = await publication(tx, key);
      if (existing && existing.mode !== c.mode) throw new Error("Publication mode mismatch");
      if (existing && existing.status !== "cancelled") continue;
      const digest = digests.get(pkg.media[platform].storageKey)!;
      await tx.query(
        "INSERT INTO media_owners(digest,brand_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
        [digest, video.brandId],
      );
      if (
        !(
          await tx.query("SELECT 1 FROM media_owners WHERE digest=$1 AND brand_id=$2", [
            digest,
            video.brandId,
          ])
        ).rows.length
      )
        throw new Error("Media already reserved by another brand");
      const slot = await choose(c, tx, a, at, video.priority);
      await tx.query(
        `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at, weekday,
           slot_kind, style_version, mode, package_id, render_id, project, created_at, updated_at,media_digest,slot_rule,slot_sample,cover_digest)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13,$14,$15,$16,$17)
         ON CONFLICT (video_id, platform) DO UPDATE
         SET cover_digest=excluded.cover_digest,private_id=NULL,cover_set=false,media_digest=excluded.media_digest,status = 'scheduled', slot_at = excluded.slot_at, weekday = excluded.weekday,
           slot_kind = excluded.slot_kind, slot_rule=excluded.slot_rule,slot_sample=excluded.slot_sample, style_version = excluded.style_version, package_id = excluded.package_id,
           render_id = excluded.render_id, updated_at = excluded.updated_at, status_reason = NULL, check_at = NULL
         WHERE publications.status = 'cancelled' AND publications.private_id IS NULL`,
        [
          id,
          a.id,
          platform,
          key,
          slot.at,
          slot.weekday,
          video.priority > 0 ? "priority" : "slot",
          pkg.data.styleVersion,
          c.mode,
          pkg.id,
          pkg.data.renders[platform].id,
          c.project,
          at,
          digest,
          slot.rule,
          slot.sample ?? null,
          cover,
        ],
      );
    }
    if (video.state === "reviewed")
      await applyVideoEvent(tx, id, { type: "slot_assigned" }, { actor: "scheduler", at });
    return listPublications(tx, id);
  });
}

/** Move only work which has not reached a remote posting endpoint. */
export function move(c: Context, key: string, exact?: Date, attempt?: number) {
  return queueTransaction(c.db, async (tx) => {
    // Lock before inspecting status. A dispatch claim must never be reset by a stale move.
    const p = (
      await tx.query<Publication>(
        `SELECT *
         FROM publications
         WHERE idempotency_key = $1
         FOR UPDATE`,
        [key],
      )
    ).rows[0];
    if (
      !p ||
      p.mode !== c.mode ||
      !["scheduled", "published", "measured"].includes(
        (await getVideo(tx, p.video_id))?.state ?? "",
      ) ||
      (attempt === undefined
        ? !(
            p.status === "scheduled" ||
            (p.status === "held" &&
              !p.platform_post_id &&
              !["unknown", "lookup_failed"].includes(p.status_reason ?? ""))
          )
        : p.status !== "publishing" || p.attempts !== attempt)
    )
      throw new Error("Publication cannot move");
    const now = c.clock.now();
    const after = exact ? now : new Date(Math.max(+now, +p.slot_at));
    const slot = await choose(c, tx, await getAccount(tx, p.account_id), after, 0, p.id, exact);
    await shift(tx, p, slot, attempt === undefined ? "operator" : "quota", now);
    return slot.at;
  });
}

/** Pull the whole video before either platform has accepted it. */
export function pull(c: Context, id: VideoId) {
  return queueTransaction(c.db, async (tx) => {
    const rows = (
      await tx.query<Publication>(
        `SELECT *
         FROM publications
         WHERE video_id = $1
         FOR UPDATE`,
        [id],
      )
    ).rows;
    if (
      !rows.length ||
      rows.some(
        (p) => p.mode !== c.mode || p.status !== "scheduled" || p.lookup_required || p.private_id,
      )
    )
      throw new Error("Cannot pull dispatched work");
    const at = c.clock.now();
    await tx.query(
      `UPDATE publications
       SET status = 'cancelled', container_id = NULL, updated_at = $2
       WHERE video_id = $1`,
      [id, at],
    );
    await applyVideoEvent(tx, id, { type: "unscheduled" }, { actor: "operator", at });
  });
}
