import { createHash } from "node:crypto";
import { CONFIRM_AFTER, GATE, IG_GATE, STALE_CLAIM, resumable, wakeup } from "./policy";
import { scopes } from "./vault";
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
  type PublicationHold,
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

async function alert(tx: Db, p: Publication, reason: PublicationHold, at: Date, detail?: string) {
  await raiseAlert(tx, {
    level: "warning",
    kind: "publication_" + reason,
    message:
      p.platform + " publication needs attention (" + reason + ")" + (detail ? " " + detail : ""),
    videoId: p.video_id,
    accountId: p.account_id,
    dedupeKey: p.id + ":" + reason,
    at,
  });
}

async function hold(c: Context, p: Publication, reason: PublicationHold, detail?: string) {
  const at = c.clock.now();
  return queueTransaction(c.db, async (tx) => {
    const result = await tx.query(
      `UPDATE publications
       SET status = 'held', status_reason = $2, updated_at = $3, lookup_required=lookup_required OR $2='unknown'
       WHERE id = $1 AND status = $4 AND attempts = $5 AND slot_at = $6
       RETURNING id`,
      [p.id, reason, at, p.status, p.attempts, p.slot_at],
    );
    if (!result.rows.length) return;
    if (reason === "auth") {
      const account = await getAccount(tx, p.account_id);
      await pauseAccount(tx, account, missingYouTubeScope(c, account) ? reconnect : reason, at);
    } else if (!["paused", "account"].includes(reason)) await alert(tx, p, reason, at, detail);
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

const reconnect = "Missing YouTube permissions. Reconnect YouTube to grant youtube.force-ssl.";
function missingYouTubeScope(c: Context, a: Account) {
  return (
    c.mode === "live" &&
    a.platform === "youtube" &&
    !scopes.youtube.every((scope) => a.scopes.includes(scope))
  );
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
  if (c.mode === "live" && !scopes[a.platform].every((scope) => a.scopes.includes(scope)))
    throw new Fault("auth");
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
  const pkg = await approved(c.db, p.video_id, c.mode);
  const media = pkg?.media[p.platform];
  if (!pkg || !media || pkg.id !== p.package_id || pkg.data.renders[p.platform]?.id !== p.render_id)
    throw new Fault("review");
  const text = p.platform === "youtube" ? pkg.data.description : pkg.data.caption;
  if (c.mode === "live" && !text.endsWith(marker(p.idempotency_key))) throw new Fault("review");
  return { account: a, data: pkg.data, media };
}

async function receipt(c: Context, p: Publication, a: Account, id: string) {
  const now = c.clock.now();
  await c.db.transaction(async (tx) => {
    if (p.platform === "instagram")
      await recordSpend(tx, budget(c, a), "media_publish", p.id, 1, now);
    await tx.query(
      `UPDATE publications
       SET status = 'published', lookup_required=false, platform_post_id = $2, updated_at = $3, check_at = $4, status_reason = NULL
       WHERE id = $1 AND attempts = $5 AND status IN ('publishing', 'held')`,
      [p.id, id, now, new Date(Math.max(+now, +p.slot_at) + CONFIRM_AFTER), p.attempts],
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
    job.cover = await c.store.get(job.data.thumbnailKey);
    if (
      !job.cover.length ||
      createHash("sha256").update(job.cover).digest("hex") !== job.publication.cover_digest
    )
      throw new Fault("preflight");
    await c.store.getToFile(job.media.storageKey, job.file);
    if ((await fileDigest(job.file)) !== job.publication.media_digest) throw new Fault("preflight");
    if (
      c.mode === "live" &&
      job.publication.platform === "instagram" &&
      !job.publication.container_id
    ) {
      const key = "delivery/" + job.publication.media_digest + ".mp4";
      await c.store.putFile(key, job.file, { contentType: "video/mp4" });
      const png = job.cover[0] === 137;
      const thumbnailKey = "delivery/" + job.publication.cover_digest + (png ? ".png" : ".jpg");
      await c.store.put(thumbnailKey, job.cover, { contentType: png ? "image/png" : "image/jpeg" });
      job.data = { ...job.data, thumbnailKey };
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

// A found YouTube upload may still be private. Only a public receipt starts verification.
async function adopt(c: Context, adapters: Adapters, p: Publication, a: Account, id: string) {
  if (p.platform === "youtube" && !(await adapters.youtube.confirm(a, id))) {
    await c.db.query(
      `UPDATE publications SET private_id=$2, lookup_required=false, status='scheduled',
       check_at=slot_at, status_reason=NULL, updated_at=$3
       WHERE id=$1 AND attempts=$4 AND status=$5`,
      [p.id, id, c.clock.now(), p.attempts, p.status],
    );
  } else await receipt(c, p, a, id);
  return "adopted" as const;
}

// Give platform indexing one delayed check. A failed read never counts as absence.
async function reconcile(c: Context, adapters: Adapters, p: Publication, a: Account) {
  try {
    if (p.private_id) {
      if (await adapters.youtube.confirm(a, p.private_id)) {
        await receipt(c, p, a, p.private_id);
        return "adopted";
      }
      await hold(
        c,
        p,
        "unpublished",
        "The uploaded video is still private. Release to check visibility again.",
      );
      return "held";
    }
    const id = await adapters[p.platform].find(a, p.idempotency_key);
    if (id) return await adopt(c, adapters, p, a, id);
    if (p.status === "held") {
      await hold(c, p, "absent", "No matching post found. Release to check again and send.");
      return "held";
    }
  } catch (error) {
    if (error instanceof Fault && error.kind === "auth")
      await pauseAccount(c.db, a, "auth", c.clock.now());
    if (p.status === "held") {
      await hold(c, p, "lookup_failed", "Check the account and release to repeat the lookup.");
      return "held";
    }
  }
  await hold(c, p, "unknown");
  return "held";
}

async function dispatch(c: Context, adapters: Adapters, p: Publication, dir: string) {
  const job: Job = {
    ...(await gate(c, p)),
    publication: p,
    file: join(dir, "video.mp4"),
    cover: Buffer.alloc(0),
    guard: async () => {
      await gate(c, p);
      // Renew ownership between resumable requests and fence stale workers.
      const owned = await c.db.query(
        "UPDATE publications SET updated_at=$3 WHERE id=$1 AND attempts=$2 AND status='publishing'",
        [p.id, p.attempts, c.clock.now()],
      );
      if (!owned.rowCount) throw new Fault("state");
    },
  };
  const a = job.account;
  // This flag survives quota moves, reconnects, operator releases and crashes.
  if (p.lookup_required) {
    const existing = p.private_id ?? (await adapters[p.platform].find(a, p.idempotency_key));
    if (existing) return adopt(c, adapters, p, a, existing);
  }
  // Creating a Reels container does not consume the publishing window.
  const spendAt =
    p.platform === "instagram" && c.clock.now() < p.slot_at ? p.slot_at : c.clock.now();
  if ((await remaining(c, c.db, a, spendAt, p.id, true, !!p.private_id)) < 1)
    throw new Fault("quota");
  await checkFile(job, c);
  await job.guard();
  // Only this compare-and-set authorizes a potentially public write. A slow
  // preparer that lost its lease cannot send after its replacement takes over.
  async function beginSend() {
    const result = await c.db.query(
      `UPDATE publications SET preparing=false,lookup_required=true,updated_at=$3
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
    if (!p.private_id) {
      if (!(await beginSend())) return "refused";
      if (c.mode === "dry_run")
        await recordSpend(
          c.db,
          budget(c, a),
          "videos.insert",
          p.id + ":" + p.attempts,
          1,
          c.clock.now(),
        );
      const uploaded = await adapters.youtube.upload(job);
      // Save the private handle before any thumbnail or visibility request.
      const saved = await c.db.query(
        `UPDATE publications SET private_id=$3,preparing=true,lookup_required=false,updated_at=$4
         WHERE id=$1 AND attempts=$2 AND status='publishing' AND NOT preparing`,
        [p.id, p.attempts, uploaded, c.clock.now()],
      );
      if (!saved.rowCount) return "refused";
      p.private_id = uploaded;
    }
    id = p.private_id;
    if (!p.cover_set) {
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
      await c.db.query(
        "UPDATE publications SET cover_set=true WHERE id=$1 AND attempts=$2 AND status='publishing'",
        [p.id, p.attempts],
      );
    }
    if (c.clock.now() < p.slot_at) {
      await c.db.query(
        `UPDATE publications SET status='scheduled',preparing=false,check_at=slot_at
         WHERE id=$1 AND attempts=$2 AND status='publishing' AND preparing`,
        [p.id, p.attempts],
      );
      return "processing";
    }
    await job.guard();
    if (!(await beginSend())) return "refused";
    if (c.mode === "dry_run") {
      for (const kind of ["videos.list", "videos.update"] as const)
        await recordSpend(
          c.db,
          budget(c, a),
          kind,
          p.id + ":" + p.attempts,
          costs[kind],
          c.clock.now(),
        );
    }
    await adapters.youtube.makePublic(job, id);
  }
  await receipt(c, p, a, id);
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
    +now - +row.updated_at >= STALE_CLAIM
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
  const resume =
    row.status === "held" &&
    resumable(row, a, {
      mode: c.mode,
      project: c.project,
      paused: await publishingPaused(c.db),
      now: +now,
    });
  const lookup = wakeup(row.status_reason) === "lookup";
  if (
    tick &&
    ((row.status === "publishing" && +now - +row.updated_at >= STALE_CLAIM) || (resume && lookup))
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
    resume &&
    !lookup &&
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
    +row.slot_at - +now > GATE ||
    (row.check_at && row.check_at > now)
  )
    return "refused";
  if (row.platform === "instagram" && +row.slot_at - +now > IG_GATE) {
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
    const detail =
      e instanceof Fault && e.kind === "refused"
        ? (e.detail ?? "Platform refused the request.") +
          " Check the submitted media and metadata before release."
        : undefined;
    await hold(c, p, reason, detail);
    return "held";
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

/** Run from the six-hour timer. Recovery never silently overrides an operator pause. */
export async function checkHealth(c: Context, adapters: Adapters, id: AccountId) {
  const a = await getAccount(c.db, id);
  if (a.mode !== c.mode) throw new Error("Account mode mismatch");
  const at = c.clock.now();
  let health: Health | undefined;
  let reason: string | null = null;
  try {
    if (c.mode === "live" && !scopes[a.platform].every((scope) => a.scopes.includes(scope))) {
      reason = "permissions";
    } else {
      health = await adapters[a.platform].health(a);
      if (!health.valid) reason = "expired";
      else if (!health.permissions) reason = "permissions";
      else if (health.remaining <= 0) reason = "quota";
      else if (health.ageDays >= 60) reason = "old";
    }
  } catch (error) {
    // A local vault failure isn't evidence of provider revocation.
    const expired = a.platform === "instagram" && a.token_expires_at && a.token_expires_at <= at;
    if (
      error instanceof Fault &&
      error.kind === "auth" &&
      (error.detail || expired || c.mode === "dry_run")
    )
      reason = "expired";
    else reason = error instanceof Fault && error.kind === "quota" ? "quota" : "transient";
  }
  const failedSince =
    reason === "transient"
      ? typeof a.health.failedSince === "number"
        ? a.health.failedSince
        : +at
      : undefined;
  const result = { ...health, reason, failedSince };
  await c.db.transaction(async (tx) => {
    await tx.query(
      `UPDATE accounts
       SET health = $2::jsonb, last_health_check_at = $3
       WHERE id = $1 AND mode = $4`,
      [id, JSON.stringify({ ...(!health ? a.health : {}), ...result }), at, c.mode],
    );
    if (reason === "expired" || reason === "permissions")
      await pauseAccount(
        tx,
        a,
        reason === "permissions" && a.platform === "youtube" && c.mode === "live"
          ? reconnect
          : reason,
        at,
      );
    if (failedSince !== undefined && +at - failedSince >= DAY)
      await raiseAlert(tx, {
        level: "warning",
        kind: "health_failed",
        accountId: id,
        brandId: a.brand_id,
        message: "Account health checks have failed for a day. Check platform connectivity.",
        dedupeKey: "health_failed:" + id,
        at,
      });
  });
  return result;
}
