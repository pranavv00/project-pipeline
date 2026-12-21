import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DAY, MINUTE, type VideoId, type AccountId } from "@studio/core";
import {
  applyVideoEvent,
  claimPublication,
  getAccount,
  getBrand,
  getVideo,
  listPublications,
  pauseAccount,
  publication,
  publishingPaused,
  queueTransaction,
  raiseAlert,
  recordSpend,
  type Db,
  type Publication,
  type Account,
} from "@studio/db";
import { preflight } from "@studio/media";
import {
  approved,
  marker,
  Fault,
  type Adapters,
  type Context,
  type Health,
  type Job,
} from "./contracts";
import { budget, costs, remaining } from "./budget";
import { fileDigest } from "./digest";
import { move } from "./scheduler";

async function settle(tx: Db, id: VideoId, at: Date) {
  const rows = await listPublications(tx, id);
  if (
    rows.some(
      (p) =>
        p.status_reason === "paused" ||
        !["cancelled", "confirmed", "held", "failed"].includes(p.status),
    )
  )
    return;
  if ((await getVideo(tx, id))?.state !== "scheduled") return;
  if (rows.some((p) => p.status === "confirmed")) {
    await applyVideoEvent(tx, id, { type: "publish_confirmed" }, { actor: "publisher", at });
  } else if (rows.some((p) => p.status_reason === "stale" || p.status_reason === "unconfirmed")) {
    await applyVideoEvent(
      tx,
      id,
      {
        type: "escalated",
        reason: rows.some((p) => p.status_reason === "stale")
          ? "stale_topic"
          : "publish_unconfirmed",
      },
      { actor: "publisher", at },
    );
  }
}

async function alert(tx: Db, p: Publication, reason: string, at: Date) {
  await raiseAlert(tx, {
    level: "warning",
    kind: "publication_" + reason,
    message: p.platform + " publication needs attention (" + reason + ")",
    videoId: p.video_id,
    accountId: p.account_id,
    dedupeKey: p.id + ":" + reason,
    at,
  });
}

async function hold(c: Context, p: Publication, reason: string) {
  const at = c.clock.now();
  return queueTransaction(c.db, async (tx) => {
    const result = await tx.query(
      `UPDATE publications
       SET status = 'held', status_reason = $2, updated_at = $3
       WHERE id = $1 AND status = $4 AND attempts = $5 AND slot_at = $6
       RETURNING id`,
      [p.id, reason, at, p.status, p.attempts, p.slot_at],
    );
    if (!result.rows.length) return;
    if (reason === "auth") await pauseAccount(tx, await getAccount(tx, p.account_id), reason, at);
    else if (!["paused", "account"].includes(reason)) await alert(tx, p, reason, at);
    if (reason === "stale") {
      await tx.query(
        `UPDATE publications
         SET status = 'held', status_reason = 'stale', updated_at = $2
         WHERE video_id = $1 AND status = 'scheduled'`,
        [p.video_id, at],
      );
    }
    await settle(tx, p.video_id, at);
  });
}

async function gate(c: Context, p: Publication) {
  if (await publishingPaused(c.db)) throw new Fault("paused");
  const a = await getAccount(c.db, p.account_id);
  if (
    a.mode !== c.mode ||
    a.status !== "active" ||
    a.platform !== p.platform ||
    p.project !== c.project
  )
    throw new Fault("account");
  const v = await getVideo(c.db, p.video_id);
  if (!v || !["scheduled", "published", "measured"].includes(v.state) || v.brandId !== a.brand_id)
    throw new Fault("state");
  if ((await getBrand(c.db, v.brandId))?.paused !== false) throw new Fault("brand");
  if (v.freshnessDeadline && +v.freshnessDeadline <= Math.max(+p.slot_at, +c.clock.now()))
    throw new Fault("stale");
  if (
    !(
      await c.db.query("SELECT 1 FROM media_owners WHERE digest=$1 AND brand_id=$2", [
        p.media_digest,
        a.brand_id,
      ])
    ).rows.length
  )
    throw new Fault("review");
  const pkg = await approved(c.db, p.video_id);
  if (!pkg || pkg.id !== p.package_id || pkg.data.renders[p.platform].id !== p.render_id)
    throw new Fault("review");
  const text = p.platform === "youtube" ? pkg.data.description : pkg.data.caption;
  if (c.mode === "live" && !text.endsWith(marker(p.idempotency_key))) throw new Fault("review");
  return { account: a, data: pkg.data, media: pkg.media[p.platform] };
}

async function receipt(c: Context, p: Publication, a: Account, id: string) {
  const now = c.clock.now();
  await c.db.transaction(async (tx) => {
    if (p.platform === "instagram")
      await recordSpend(tx, budget(c, a), "media_publish", p.id, 1, now);
    await tx.query(
      `UPDATE publications
       SET status = 'published', platform_post_id = $2, updated_at = $3, check_at = $4, status_reason = NULL
       WHERE id = $1 AND attempts = $5 AND status IN ('publishing', 'held')`,
      [p.id, id, now, new Date(Math.max(+now, +p.slot_at) + 15 * MINUTE), p.attempts],
    );
  });
}

async function verify(c: Context, adapters: Adapters, p: Publication, a: Account) {
  const now = c.clock.now();
  if (c.mode === "dry_run" && p.platform === "youtube")
    await recordSpend(c.db, budget(c, a), "videos.list", p.id, costs["videos.list"], now);
  let publicAt: Date | undefined;
  try {
    publicAt = await adapters[p.platform].confirm(a, p.platform_post_id!);
  } catch (error) {
    if (error instanceof Fault && error.kind === "auth") await pauseAccount(c.db, a, "auth", now);
  }
  if (!publicAt || !Number.isFinite(+publicAt)) {
    await hold(c, p, "unconfirmed");
    return;
  }
  await queueTransaction(c.db, async (tx) => {
    await tx.query(
      `UPDATE publications
       SET status = 'confirmed', published_at = $2, confirmed_at = $3, updated_at = $3
       WHERE id = $1 AND status = 'published'`,
      [p.id, publicAt, now],
    );
    await settle(tx, p.video_id, now);
  });
}

async function checkFile(job: Job, c: Context) {
  const dest =
    job.publication.platform === "instagram"
      ? "instagram_reels"
      : job.media.aspect === "9:16"
        ? "youtube_shorts"
        : "youtube_long";
  try {
    await c.store.getToFile(job.media.storageKey, job.file);
    if ((await fileDigest(job.file)) !== job.publication.media_digest) throw new Fault("preflight");
    if (
      c.mode === "live" &&
      job.publication.platform === "instagram" &&
      !job.publication.container_id
    ) {
      const key = "delivery/" + job.publication.media_digest + ".mp4";
      await c.store.putFile(key, job.file, { contentType: "video/mp4" });
      job.media = { ...job.media, storageKey: key };
    }
    const result = await preflight(job.file, dest);
    const { sizeBytes, width, height } = result.info;
    if (
      result.ok &&
      sizeBytes === job.media.sizeBytes &&
      width === job.media.width &&
      height === job.media.height
    )
      return;
  } catch {
    /* Storage and probing errors may contain signed URLs. */
  }
  throw new Fault("preflight");
}

// Once an upload might have reached a channel, even a failed lookup cannot authorize a retry.
async function reconcile(c: Context, adapters: Adapters, p: Publication, a: Account) {
  try {
    const id = await adapters[p.platform].find(a, p.idempotency_key);
    if (id) {
      await receipt(c, p, a, id);
      return "adopted";
    }
  } catch (error) {
    if (error instanceof Fault && error.kind === "auth")
      await pauseAccount(c.db, a, "auth", c.clock.now());
  }
  if (p.status === "held") return "refused";
  await hold(c, p, "unknown");
  return "held";
}

async function dispatch(c: Context, adapters: Adapters, p: Publication, dir: string) {
  const job: Job = {
    ...(await gate(c, p)),
    publication: p,
    file: join(dir, "video.mp4"),
    guard: async () => {
      await gate(c, p);
    },
  };
  const a = job.account;
  // Creating a Reels container does not consume the publishing window.
  const spendAt =
    p.platform === "instagram" && c.clock.now() < p.slot_at ? p.slot_at : c.clock.now();
  if ((await remaining(c, c.db, a, spendAt, p.id, true)) < 1) throw new Fault("quota");
  await checkFile(job, c);
  await job.guard();
  // Only this compare-and-set authorizes a potentially public write. A slow
  // preparer that lost its lease cannot send after its replacement takes over.
  async function beginSend() {
    const result = await c.db.query(
      `UPDATE publications SET preparing=false,updated_at=$3
      WHERE id=$1 AND attempts=$2 AND status='publishing' AND preparing`,
      [p.id, p.attempts, c.clock.now()],
    );
    return result.rowCount === 1;
  }
  let id: string;
  if (p.platform === "instagram") {
    const container = p.container_id ?? (await adapters.instagram.create(job));
    if (
      !p.container_id &&
      !(
        await c.db.query(
          `UPDATE publications SET container_id=$3,updated_at=$4
      WHERE id=$1 AND attempts=$2 AND status='publishing' AND preparing`,
          [p.id, p.attempts, container, c.clock.now()],
        )
      ).rowCount
    )
      return "refused";
    const ready = await adapters.instagram.ready(a, container);
    if (!ready || c.clock.now() < p.slot_at) {
      if (+c.clock.now() - +p.slot_at >= DAY) throw new Fault("processing");
      await c.db.query(
        `UPDATE publications
         SET status = 'scheduled', container_id = $2, check_at = $3
         WHERE id = $1 AND status = 'publishing' AND attempts = $4`,
        [p.id, container, new Date(ready ? +p.slot_at : +c.clock.now() + MINUTE), p.attempts],
      );
      return "processing";
    }
    await job.guard();
    if (!(await beginSend())) return "refused";
    id = await adapters.instagram.publish(job, container);
  } else {
    if (c.mode === "dry_run")
      await recordSpend(
        c.db,
        budget(c, a),
        "videos.insert",
        p.id + ":" + p.attempts,
        1,
        c.clock.now(),
      );
    if (!(await beginSend())) return "refused";
    id = await adapters.youtube.upload(job);
  }
  // Persist acceptance before any secondary operation can fail.
  await receipt(c, p, a, id);
  if (p.platform === "youtube") {
    try {
      await job.guard();
      if (c.mode === "dry_run")
        await recordSpend(
          c.db,
          budget(c, a),
          "thumbnails.set",
          p.id,
          costs["thumbnails.set"],
          c.clock.now(),
        );
      await adapters.youtube.thumbnail(job, id);
    } catch (e) {
      if (e instanceof Fault && e.kind === "auth")
        await pauseAccount(c.db, a, "auth", c.clock.now());
      await alert(c.db, p, "thumbnail", c.clock.now());
    }
  }
  return "sent";
}

/** Run one due activity. After the send boundary, recovery is lookup-only. */
export async function publish(c: Context, adapters: Adapters, key: string, tick = false) {
  const row = await publication(c.db, key);
  if (!row || row.mode !== c.mode) return "refused";
  const now = c.clock.now();
  const a = await getAccount(c.db, row.account_id);
  if (a.mode !== c.mode) return "refused";
  if (
    tick &&
    row.status === "publishing" &&
    row.preparing &&
    +now - +row.updated_at >= 30 * MINUTE
  ) {
    const reset = await c.db.query(
      `UPDATE publications SET status='scheduled',preparing=false
      WHERE id=$1 AND status='publishing' AND preparing AND attempts=$2 AND updated_at=$3`,
      [row.id, row.attempts, row.updated_at],
    );
    if (!reset.rowCount) return "refused";
    row.status = "scheduled";
  }
  if (tick && row.status === "published" && row.check_at && row.check_at <= now) {
    await verify(c, adapters, row, a);
    return "checked";
  }
  if (
    tick &&
    ((row.status === "publishing" && +now - +row.updated_at >= 30 * MINUTE) ||
      (row.status === "held" &&
        row.status_reason === "unknown" &&
        +now - +row.updated_at >= 15 * MINUTE))
  ) {
    if (row.status === "held") {
      const claim = await c.db.query(
        `UPDATE publications SET updated_at=$2
         WHERE id=$1 AND status='held' AND status_reason='unknown' AND updated_at=$3`,
        [row.id, now, row.updated_at],
      );
      if (!claim.rowCount) return "refused";
    }
    return reconcile(c, adapters, row, a);
  }
  if (
    row.status === "held" &&
    !row.platform_post_id &&
    (row.status_reason === "paused" ||
      (["auth", "account"].includes(row.status_reason ?? "") &&
        a.status === "active" &&
        row.project === c.project)) &&
    !(await publishingPaused(c.db)) &&
    ["scheduled", "published", "measured"].includes(
      (await getVideo(c.db, row.video_id))?.state ?? "",
    )
  ) {
    await c.db.query(
      `UPDATE publications
       SET status = 'scheduled', status_reason = NULL
       WHERE id = $1 AND status = 'held' AND status_reason = $2 AND attempts=$3 AND platform_post_id IS NULL`,
      [row.id, row.status_reason, row.attempts],
    );
    row.status = "scheduled";
  }
  if (
    row.status !== "scheduled" ||
    +row.slot_at - +now > 30 * MINUTE ||
    (row.check_at && row.check_at > now)
  )
    return "refused";
  if (row.platform === "instagram" && +row.slot_at - +now > 5 * MINUTE) {
    try {
      await gate(c, row);
    } catch (e) {
      await hold(c, row, e instanceof Fault ? e.kind : "review");
      return "held";
    }
    return "waiting";
  }
  const p = await claimPublication(c.db, row, now);
  if (!p) return "refused";
  let dir: string | undefined;
  try {
    dir = await mkdtemp(join(tmpdir(), "studio-publish-"));
    return await dispatch(c, adapters, p, dir);
  } catch (e) {
    const reason = e instanceof Fault ? e.kind : "unknown";
    if (reason === "unknown") return reconcile(c, adapters, p, a);
    if (reason === "quota") {
      try {
        await move(c, key, undefined, p.attempts);
        return "moved";
      } catch {
        /* No eligible slot. */
      }
    }
    await hold(c, p, reason);
    return "held";
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

/** Run from the six-hour timer. Recovery never silently overrides an operator pause. */
export async function checkHealth(c: Context, adapters: Adapters, id: AccountId) {
  const a = await getAccount(c.db, id);
  if (a.mode !== c.mode) throw new Error("Account mode mismatch");
  let health: Health;
  try {
    health = await adapters[a.platform].health(a);
  } catch (error) {
    const quota = error instanceof Fault && error.kind === "quota";
    health = {
      valid: quota,
      permissions: quota,
      remaining: 0,
      ageDays: a.token_obtained_at ? (+c.clock.now() - +a.token_obtained_at) / DAY : 0,
    };
  }
  const at = c.clock.now();
  const reason = !health.valid
    ? "expired"
    : health.ageDays >= 60
      ? "old"
      : !health.permissions
        ? "permissions"
        : health.remaining <= 0
          ? "quota"
          : null;
  await c.db.transaction(async (tx) => {
    await tx.query(
      `UPDATE accounts
       SET health = $2::jsonb, last_health_check_at = $3
       WHERE id = $1 AND mode = $4`,
      [id, JSON.stringify({ ...health, reason }), at, c.mode],
    );
    if (reason) await pauseAccount(tx, a, reason, at);
  });
  return { ...health, reason };
}
