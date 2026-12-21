import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrandId, CandidateId, StyleId, UserId, type VideoId } from "@studio/core";
import { describe, expect, it } from "vitest";
import {
  DEMO_BRAND_ID,
  EXPLAINER_STYLE_ID,
  LOCAL_OWNER_USER_ID,
  LOCAL_WORKSPACE_ID,
  MIGRATIONS_DIR,
  NEWS_STYLE_ID,
  SERVICE_TABLES,
  addMembership,
  applyVideoEvent,
  connectPostgres,
  createVideo,
  ensureAccount,
  forWorkspace,
  listMemberships,
  migrate,
  openDb,
  openEmbedded,
  publisherHeartbeat,
  publishingPaused,
  quotaUsed,
  readLiveStamp,
  readSignals,
  recordSpend,
  saveArtifact,
  seedDemo,
  servicePublishingPaused,
  setPublishingPaused,
  setServicePublishingPaused,
  toVector,
  type Db,
} from "../src/index";
import {
  PASSING_SCORES,
  createTwoWorkspaces,
  createVideoAt,
  recordTestReview,
} from "../src/testing";

const SERVICE_SET = new Set<string>(SERVICE_TABLES);
const UNIT_VEC = toVector(Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0)));
const NOW = new Date("2026-12-21T12:00:00Z");

async function listPublicTables(db: Db): Promise<string[]> {
  const { rows } = await db.query<{ relname: string }>(
    `SELECT c.relname
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY c.relname`,
  );
  return rows.map((r) => r.relname);
}

/**
 * Inspects pg_catalog and returns every tenancy coverage violation found.
 * Extracted so a negative test can add a bare table and prove the lever catches it.
 */
async function tenancyCoverageProblems(db: Db): Promise<string[]> {
  const problems: string[] = [];
  const tables = await listPublicTables(db);
  const tenantTables = tables.filter((t) => !SERVICE_SET.has(t));

  // Role attributes and ownership.
  const roleRow = (
    await db.query<{
      rolcanlogin: boolean;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
    }>(
      `SELECT rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
         FROM pg_roles WHERE rolname = 'studio_app'`,
    )
  ).rows[0];
  if (!roleRow) {
    problems.push("role studio_app is missing");
  } else {
    if (roleRow.rolcanlogin) problems.push("studio_app must be NOLOGIN");
    if (roleRow.rolsuper) problems.push("studio_app must not be SUPERUSER");
    if (roleRow.rolbypassrls) problems.push("studio_app must not have BYPASSRLS");
    if (roleRow.rolcreatedb) problems.push("studio_app must not have CREATEDB");
    if (roleRow.rolcreaterole) problems.push("studio_app must not have CREATEROLE");
  }
  const owned = await db.query<{ relname: string }>(
    `SELECT c.relname
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_roles r ON r.oid = c.relowner
      WHERE n.nspname = 'public' AND r.rolname = 'studio_app'`,
  );
  if (owned.rows.length > 0) {
    problems.push(`studio_app owns relations: ${owned.rows.map((r) => r.relname).join(", ")}`);
  }

  for (const tbl of tenantTables) {
    const col = (
      await db.query<{
        typname: string;
        attnotnull: boolean;
        def: string | null;
      }>(
        `SELECT t.typname, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS def
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'workspace_id' AND NOT a.attisdropped
           JOIN pg_type t ON t.oid = a.atttypid
           LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
          WHERE n.nspname = 'public' AND c.relname = $1`,
        [tbl],
      )
    ).rows[0];
    if (!col) {
      problems.push(`${tbl}: missing workspace_id column`);
      continue;
    }
    if (col.typname !== "uuid") problems.push(`${tbl}: workspace_id is ${col.typname}, not uuid`);
    if (!col.attnotnull) problems.push(`${tbl}: workspace_id must be NOT NULL`);
    if (!col.def?.includes("current_setting('app.workspace_id'")) {
      problems.push(`${tbl}: workspace_id default missing app.workspace_id (${col.def})`);
    }

    const rls = (
      await db.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
        `SELECT c.relrowsecurity, c.relforcerowsecurity
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = $1`,
        [tbl],
      )
    ).rows[0]!;
    if (!rls.relrowsecurity) problems.push(`${tbl}: RLS not enabled`);
    if (!rls.relforcerowsecurity) problems.push(`${tbl}: RLS not forced`);

    const policies = (
      await db.query<{
        polname: string;
        polcmd: string;
        qual: string | null;
        with_check: string | null;
      }>(
        `SELECT p.polname, p.polcmd,
                pg_get_expr(p.polqual, p.polrelid) AS qual,
                pg_get_expr(p.polwithcheck, p.polrelid) AS with_check
           FROM pg_policy p
           JOIN pg_class c ON c.oid = p.polrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = $1`,
        [tbl],
      )
    ).rows;
    const hasTenantPolicy = policies.some(
      (p) =>
        p.polcmd === "*" &&
        Boolean(p.qual?.includes("current_setting('app.workspace_id'")) &&
        Boolean(p.with_check?.includes("current_setting('app.workspace_id'")),
    );
    if (!hasTenantPolicy) {
      problems.push(`${tbl}: missing FOR ALL tenant policy with USING and WITH CHECK`);
    }

    // Every FK from this tenant table to another tenant table must be composite on workspace_id.
    const fks = (
      await db.query<{
        conname: string;
        ref_table: string;
        src_cols: string[];
        ref_cols: string[];
      }>(
        `SELECT k.conname,
                ref_c.relname AS ref_table,
                ARRAY(
                  SELECT a.attname::text
                    FROM unnest(k.conkey) WITH ORDINALITY AS u(attnum, ord)
                    JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.attnum
                   ORDER BY u.ord
                ) AS src_cols,
                ARRAY(
                  SELECT a.attname::text
                    FROM unnest(k.confkey) WITH ORDINALITY AS u(attnum, ord)
                    JOIN pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = u.attnum
                   ORDER BY u.ord
                ) AS ref_cols
           FROM pg_constraint k
           JOIN pg_class src_c ON src_c.oid = k.conrelid
           JOIN pg_namespace src_n ON src_n.oid = src_c.relnamespace
           JOIN pg_class ref_c ON ref_c.oid = k.confrelid
           JOIN pg_namespace ref_n ON ref_n.oid = ref_c.relnamespace
          WHERE k.contype = 'f'
            AND src_n.nspname = 'public'
            AND ref_n.nspname = 'public'
            AND src_c.relname = $1`,
        [tbl],
      )
    ).rows;
    for (const fk of fks) {
      if (SERVICE_SET.has(fk.ref_table)) continue;
      if (!fk.src_cols.includes("workspace_id") || !fk.ref_cols.includes("workspace_id")) {
        problems.push(
          `${tbl}.${fk.conname} -> ${fk.ref_table} is not composite on workspace_id (${fk.src_cols.join(",")})`,
        );
      }
    }

    // studio_app needs DML grants on every tenant table.
    const privs = (
      await db.query<{ ok: boolean }>(
        `SELECT has_table_privilege('studio_app', $1, 'SELECT')
            AND has_table_privilege('studio_app', $1, 'INSERT')
            AND has_table_privilege('studio_app', $1, 'UPDATE')
            AND has_table_privilege('studio_app', $1, 'DELETE') AS ok`,
        [`public.${tbl}`],
      )
    ).rows[0]!;
    if (!privs.ok) problems.push(`${tbl}: studio_app missing DML privileges`);
  }

  // Every view must run as security_invoker = true.
  const views = (
    await db.query<{ relname: string; reloptions: string[] | null }>(
      `SELECT c.relname, c.reloptions
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'v'
        ORDER BY c.relname`,
    )
  ).rows;
  for (const v of views) {
    if (!v.reloptions?.includes("security_invoker=true")) {
      problems.push(`view ${v.relname}: missing security_invoker=true`);
    }
  }

  // studio_app needs USAGE on every sequence, and no access to schema_migrations.
  const seqs = (
    await db.query<{ relname: string; ok: boolean }>(
      `SELECT c.relname, has_sequence_privilege('studio_app', c.oid, 'USAGE') AS ok
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'S'`,
    )
  ).rows;
  for (const s of seqs) {
    if (!s.ok) problems.push(`sequence ${s.relname}: studio_app missing USAGE`);
  }
  const migPriv = (
    await db.query<{ any_priv: boolean }>(
      `SELECT has_table_privilege('studio_app', 'public.schema_migrations', 'SELECT, INSERT, UPDATE, DELETE') AS any_priv`,
    )
  ).rows[0]!;
  if (migPriv.any_priv) problems.push("studio_app must not have access to schema_migrations");

  // accounts (platform, external_id) stays intentionally global.
  const accountsGlobal = (
    await db.query<{ ok: boolean }>(
      `SELECT EXISTS (
         SELECT 1
           FROM pg_constraint k
          WHERE k.conrelid = 'public.accounts'::regclass
            AND k.contype = 'u'
            AND ARRAY(
              SELECT a.attname::text
                FROM unnest(k.conkey) WITH ORDINALITY AS u(attnum, ord)
                JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.attnum
               ORDER BY u.ord
            ) = ARRAY['platform', 'external_id']
       ) AS ok`,
    )
  ).rows[0]!;
  if (!accountsGlobal.ok) problems.push("accounts UNIQUE (platform, external_id) must stay global");

  return problems;
}

interface TenantCase {
  table: string;
  /** Identifies A's seeded row for SELECT / UPDATE / DELETE checks. */
  selectSql: string;
  selectParams: readonly unknown[];
  updateSql: string;
  updateParams: readonly unknown[];
  deleteSql: string;
  deleteParams: readonly unknown[];
  /** Inserts a row explicitly naming workspace A (must fail RLS). */
  insertForA: { sql: string; params: readonly unknown[] };
  /** Inserts a row in workspace B referencing one of A's parent ids (must fail). */
  crossFkFromB?: { sql: string; params: readonly unknown[] }[];
}

async function seedTenantWorld(
  db: Db,
  brandId: BrandId,
  label: string,
): Promise<{
  cases: Record<string, TenantCase>;
  ids: {
    brandId: BrandId;
    ytId: string;
    igId: string;
    candidateId: string;
    videoId: VideoId;
    eventId: number;
    packageId: string;
    renderId: string;
    reviewId: string;
    publicationId: string;
    mediaDigest: string;
    styleId: string;
    day: string;
    lessonVideoIds: string[];
  };
}> {
  const day = "2026-12-21";
  const yt = await ensureAccount(db, brandId, "youtube", "dry_run");
  const ig = await ensureAccount(db, brandId, "instagram", "dry_run");
  await db.query("UPDATE accounts SET external_id = $2 WHERE id = $1", [yt.id, `yt-${label}`]);
  await db.query("UPDATE accounts SET external_id = $2 WHERE id = $1", [ig.id, `ig-${label}`]);

  const cand = (
    await db.query<{ id: string }>(
      `INSERT INTO candidates (brand_id, source, source_item_id, url, title)
       VALUES ($1, 'rss', $2, $3, $4) RETURNING id`,
      [brandId, `item-${label}`, `https://example.com/${label}`, `Candidate ${label}`],
    )
  ).rows[0]!.id;

  const { videoId } = await createVideo(
    db,
    { brandId, candidateId: cand as never, topic: `Video ${label}` },
    { actor: "test", at: NOW },
  );
  await applyVideoEvent(db, videoId, { type: "topic_approved" }, { actor: "test", at: NOW });
  await applyVideoEvent(db, videoId, { type: "script_written" }, { actor: "test", at: NOW });
  await applyVideoEvent(db, videoId, { type: "scenes_planned" }, { actor: "test", at: NOW });
  const render = (
    await saveArtifact(db, {
      videoId,
      kind: "render",
      variant: "9:16",
      storageKey: `render/${label}.mp4`,
      createdBy: "test",
    })
  ).artifact;
  await applyVideoEvent(db, videoId, { type: "render_completed" }, { actor: "test", at: NOW });
  await applyVideoEvent(db, videoId, { type: "package_built" }, { actor: "test", at: NOW });
  await recordTestReview(db, videoId, PASSING_SCORES, "dry_run");
  const pkg = (
    await db.query<{ id: string }>(
      "SELECT id FROM artifacts WHERE video_id = $1 AND kind = 'package' ORDER BY version DESC LIMIT 1",
      [videoId],
    )
  ).rows[0]!.id;
  await applyVideoEvent(db, videoId, { type: "review_passed" }, { actor: "test", at: NOW });
  await applyVideoEvent(db, videoId, { type: "slot_assigned" }, { actor: "test", at: NOW });

  const eventRow = (
    await db.query<{ id: number }>(
      "SELECT id FROM video_events WHERE video_id = $1 ORDER BY id LIMIT 1",
      [videoId],
    )
  ).rows[0]!.id;
  const reviewId = (
    await db.query<{ id: string }>("SELECT id FROM reviews WHERE video_id = $1 LIMIT 1", [videoId])
  ).rows[0]!.id;

  const customStyleId = (
    await db.query<{ id: string }>(
      `INSERT INTO styles (slug, name, description, spec)
       VALUES ($1, $2, 'custom', '{}'::jsonb) RETURNING id`,
      [`custom-${label}`, `Custom ${label}`],
    )
  ).rows[0]!.id;
  await db.query("INSERT INTO brand_styles (brand_id, style_id) VALUES ($1, $2)", [
    brandId,
    customStyleId,
  ]);

  const mediaDigest = `digest-${label}`;
  await db.query("INSERT INTO media_owners (digest, brand_id) VALUES ($1, $2)", [
    mediaDigest,
    brandId,
  ]);

  await db.query(
    `INSERT INTO topic_locks (topic_key, brand_id, video_id, embedding, expires_at)
     VALUES ($1, $2, $3, $4::vector, $5)`,
    [`topic-${label}`, brandId, videoId, UNIT_VEC, new Date("2026-12-25T00:00:00Z")],
  );

  const pubId = (
    await db.query<{ id: string }>(
      `INSERT INTO publications
         (video_id, account_id, platform, idempotency_key, slot_at, status, status_reason,
          published_at, confirmed_at, package_id, render_id, media_digest)
       VALUES ($1, $2, 'youtube', $3, $4, 'confirmed', NULL, $4, $4, $5, $6, $7)
       RETURNING id`,
      [videoId, yt.id, `pub-key-${label}`, NOW, pkg, render.id, mediaDigest],
    )
  ).rows[0]!.id;

  const metricId = (
    await db.query<{ id: string }>(
      `INSERT INTO metrics (publication_id, checkpoint, captured_at, stats)
       VALUES ($1, '7d', $2, '{"views": 100}'::jsonb) RETURNING id`,
      [pubId, new Date(NOW.getTime() + 168 * 3600_000)],
    )
  ).rows[0]!.id;

  // Need 10 measured videos for lesson_evidence trigger, so seed 10 measured videos in a helper.
  const lessonVideoIds: string[] = [];
  for (let i = 0; i < 10; i++) {
    const lv = (
      await createVideo(db, { brandId, topic: `Lesson ${label} ${i}` }, { actor: "test", at: NOW })
    ).videoId;
    await applyVideoEvent(db, lv, { type: "topic_approved" }, { actor: "test", at: NOW });
    await applyVideoEvent(db, lv, { type: "script_written" }, { actor: "test", at: NOW });
    await applyVideoEvent(db, lv, { type: "scenes_planned" }, { actor: "test", at: NOW });
    await applyVideoEvent(db, lv, { type: "render_completed" }, { actor: "test", at: NOW });
    await applyVideoEvent(db, lv, { type: "package_built" }, { actor: "test", at: NOW });
    await recordTestReview(db, lv, PASSING_SCORES, "live");
    await applyVideoEvent(db, lv, { type: "review_passed" }, { actor: "test", at: NOW });
    await applyVideoEvent(db, lv, { type: "slot_assigned" }, { actor: "test", at: NOW });
    const lslot = new Date(NOW.getTime() + (i + 10) * 86_400_000);
    const lpub = (
      await db.query<{ id: string }>(
        `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at, status, mode, published_at)
         VALUES ($1, $2, 'youtube', $3, $4, 'confirmed', 'dry_run', $4) RETURNING id`,
        [lv, yt.id, `lesson-pub-${label}-${i}`, lslot],
      )
    ).rows[0]!.id;
    await db.query(
      `INSERT INTO metrics (publication_id, checkpoint, captured_at, stats)
       VALUES ($1, '7d', $2, '{"views": 100}'::jsonb)`,
      [lpub, new Date(lslot.getTime() + 168 * 3600_000)],
    );
    await applyVideoEvent(db, lv, { type: "publish_confirmed" }, { actor: "test", at: NOW });
    await applyVideoEvent(db, lv, { type: "metrics_collected" }, { actor: "test", at: NOW });
    lessonVideoIds.push(lv);
  }
  const lessonId = (
    await db.query<{ id: string }>(
      `INSERT INTO lessons (brand_id, mode, statement, evidence, evidence_count, status, evidence_key)
       VALUES ($1, 'dry_run', $2, $3::jsonb, 10, 'retired', $4) RETURNING id`,
      [
        brandId,
        `Lesson ${label}`,
        JSON.stringify({ platform: "youtube", videoIds: lessonVideoIds }),
        `ev-${label}`,
      ],
    )
  ).rows[0]!.id;

  const agentRunId = (
    await db.query<{ id: string }>(
      `INSERT INTO agent_runs (role, brand_id, video_id, mode, status)
       VALUES ('analyst', $1, $2, 'fixture', 'ok') RETURNING id`,
      [brandId, videoId],
    )
  ).rows[0]!.id;

  const alertId = (
    await db.query<{ id: string }>(
      `INSERT INTO alerts (level, kind, message, brand_id, account_id, video_id, dedupe_key)
       VALUES ('info', 'test', $1, $2, $3, $4, $5) RETURNING id`,
      [`Alert ${label}`, brandId, yt.id, videoId, `alert-${label}`],
    )
  ).rows[0]!.id;

  await setPublishingPaused(db, false, NOW);
  await db.query("INSERT INTO system_flags (key, value, updated_at) VALUES ($1, $2::jsonb, $3)", [
    `flag-${label}`,
    JSON.stringify({ label }),
    NOW,
  ]);

  await db.query(
    `INSERT INTO scout_reads (brand_id, day, source, source_item_id)
     VALUES ($1, $2, 'rss', $3)`,
    [brandId, day, `sr-${label}`],
  );
  await db.query(`INSERT INTO scout_breakers (brand_id, source, failures) VALUES ($1, 'rss', 1)`, [
    brandId,
  ]);
  await db.query(`INSERT INTO view_history (candidate_id, polled_at, views) VALUES ($1, $2, 42)`, [
    cand,
    NOW,
  ]);
  await db.query(
    `INSERT INTO video_progress (video_id, stage, activity) VALUES ($1, 'writer', $2)`,
    [videoId, `Writing ${label}`],
  );
  const pollId = (
    await db.query<{ id: number }>(
      `INSERT INTO scout_polls (brand_id, source, day, started_at, finished_at, status, fetched, new_items, refreshed_items)
       VALUES ($1, 'rss', $2, $3, $3, 'ok', 1, 1, 0) RETURNING id`,
      [brandId, day, NOW],
    )
  ).rows[0]!.id;
  await db.query(
    `INSERT INTO research_runs (brand_id, day, status, result)
     VALUES ($1, $2, 'done', '{}'::jsonb)`,
    [brandId, day],
  );
  await db.query(
    `INSERT INTO review_assessments (event_id, package_id, assessment)
     VALUES ($1, $2, '{}'::jsonb)`,
    [eventRow, pkg],
  );
  await db.query(
    `INSERT INTO publishing_waits (video_id, mode, waiting_for)
     VALUES ($1, 'dry_run', 'operator')`,
    [videoId],
  );
  const expId = (
    await db.query<{ id: string }>(
      `INSERT INTO learning_experiments (brand_id, mode, platform, variable, metric, arms, started_at)
       VALUES ($1, 'dry_run', 'youtube', 'hook_style', 'views', '[]'::jsonb, $2) RETURNING id`,
      [brandId, NOW],
    )
  ).rows[0]!.id;
  await db.query(
    `INSERT INTO performance_runs (brand_id, mode, batch, outcome)
     VALUES ($1, 'dry_run', $2, '{}'::jsonb)`,
    [brandId, `batch-${label}`],
  );
  await db.query(
    `INSERT INTO daily_videos (video_id, brand_id, day, capacity, claimed)
     VALUES ($1, $2, $3, 1, true)`,
    [videoId, brandId, day],
  );
  const variantTestId = (
    await db.query<{ id: string }>(
      `INSERT INTO variant_tests (brand_id, mode, publication_id, series, kind, variants, minutes, created_at)
       VALUES ($1, 'dry_run', $2, $3, 'cover', '["a","b"]'::jsonb, 60, $4) RETURNING id`,
      [brandId, pubId, `series-${label}`, NOW],
    )
  ).rows[0]!.id;

  return {
    ids: {
      brandId,
      ytId: yt.id,
      igId: ig.id,
      candidateId: cand,
      videoId,
      eventId: eventRow,
      packageId: pkg,
      renderId: render.id,
      reviewId,
      publicationId: pubId,
      mediaDigest,
      styleId: customStyleId,
      day,
      lessonVideoIds,
    },
    cases: {
      brands: {
        table: "brands",
        selectSql: "SELECT id FROM brands WHERE id = $1",
        selectParams: [brandId],
        updateSql: "UPDATE brands SET name = 'hijack' WHERE id = $1",
        updateParams: [brandId],
        deleteSql: "DELETE FROM brands WHERE id = $1",
        deleteParams: [brandId],
        insertForA: {
          sql: "INSERT INTO brands (workspace_id, slug, name, language, profile) VALUES ($1, $2, 'x', 'en', '{}'::jsonb)",
          params: [], // filled with target workspace id at runtime
        },
      },
      accounts: {
        table: "accounts",
        selectSql: "SELECT id FROM accounts WHERE id = $1",
        selectParams: [yt.id],
        updateSql: "UPDATE accounts SET handle = 'hijack' WHERE id = $1",
        updateParams: [yt.id],
        deleteSql: "DELETE FROM accounts WHERE id = $1",
        deleteParams: [yt.id],
        insertForA: {
          sql: "INSERT INTO accounts (workspace_id, brand_id, platform) VALUES ($1, $2, 'youtube')",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO accounts (brand_id, platform) VALUES ($1, 'youtube')",
            params: [brandId],
          },
        ],
      },
      brand_styles: {
        table: "brand_styles",
        selectSql: "SELECT style_id FROM brand_styles WHERE brand_id = $1 AND style_id = $2",
        selectParams: [brandId, NEWS_STYLE_ID],
        updateSql: "UPDATE brand_styles SET style_id = $2 WHERE brand_id = $1 AND style_id = $3",
        updateParams: [brandId, EXPLAINER_STYLE_ID, NEWS_STYLE_ID],
        deleteSql: "DELETE FROM brand_styles WHERE brand_id = $1 AND style_id = $2",
        deleteParams: [brandId, NEWS_STYLE_ID],
        insertForA: {
          sql: "INSERT INTO brand_styles (workspace_id, brand_id, style_id) VALUES ($1, $2, $3)",
          params: [brandId, EXPLAINER_STYLE_ID],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO brand_styles (brand_id, style_id) VALUES ($1, $2)",
            params: [brandId, NEWS_STYLE_ID],
          },
        ],
      },
      candidates: {
        table: "candidates",
        selectSql: "SELECT id FROM candidates WHERE id = $1",
        selectParams: [cand],
        updateSql: "UPDATE candidates SET title = 'hijack' WHERE id = $1",
        updateParams: [cand],
        deleteSql: "DELETE FROM candidates WHERE id = $1",
        deleteParams: [cand],
        insertForA: {
          sql: "INSERT INTO candidates (workspace_id, brand_id, source, source_item_id, url, title) VALUES ($1, $2, 'rss', 'x', 'https://e.com', 'x')",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO candidates (brand_id, source, source_item_id, url, title) VALUES ($1, 'rss', 'cross', 'https://e.com', 'x')",
            params: [brandId],
          },
        ],
      },
      videos: {
        table: "videos",
        selectSql: "SELECT id FROM videos WHERE id = $1",
        selectParams: [videoId],
        updateSql: "UPDATE videos SET topic = 'hijack' WHERE id = $1",
        updateParams: [videoId],
        deleteSql: "DELETE FROM videos WHERE id = $1",
        deleteParams: [videoId],
        insertForA: {
          sql: "INSERT INTO videos (workspace_id, brand_id, topic) VALUES ($1, $2, 'x')",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO videos (brand_id, topic) VALUES ($1, 'cross')",
            params: [brandId],
          },
        ],
      },
      video_events: {
        table: "video_events",
        selectSql: "SELECT id FROM video_events WHERE id = $1",
        selectParams: [eventRow],
        updateSql: "UPDATE video_events SET detail = 'hijack' WHERE id = $1",
        updateParams: [eventRow],
        deleteSql: "DELETE FROM video_events WHERE id = $1",
        deleteParams: [eventRow],
        insertForA: {
          sql: "INSERT INTO video_events (workspace_id, video_id, event, to_state, actor) VALUES ($1, $2, '{}'::jsonb, 'candidate', 'x')",
          params: [videoId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO video_events (video_id, event, to_state, actor) VALUES ($1, '{}'::jsonb, 'candidate', 'x')",
            params: [videoId],
          },
        ],
      },
      topic_locks: {
        table: "topic_locks",
        selectSql: "SELECT topic_key FROM topic_locks WHERE topic_key = $1",
        selectParams: [`topic-${label}`],
        updateSql: "UPDATE topic_locks SET expires_at = now() WHERE topic_key = $1",
        updateParams: [`topic-${label}`],
        deleteSql: "DELETE FROM topic_locks WHERE topic_key = $1",
        deleteParams: [`topic-${label}`],
        insertForA: {
          sql: "INSERT INTO topic_locks (workspace_id, topic_key, brand_id, expires_at) VALUES ($1, 'k-cross', $2, now())",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO topic_locks (topic_key, brand_id, expires_at) VALUES ('k-cross', $1, now())",
            params: [brandId],
          },
        ],
      },
      artifacts: {
        table: "artifacts",
        selectSql: "SELECT id FROM artifacts WHERE id = $1",
        selectParams: [pkg],
        updateSql: "UPDATE artifacts SET created_by = 'hijack' WHERE id = $1",
        updateParams: [pkg],
        deleteSql: "DELETE FROM artifacts WHERE id = $1",
        deleteParams: [pkg],
        insertForA: {
          sql: "INSERT INTO artifacts (workspace_id, video_id, kind, version, content, created_by) VALUES ($1, $2, 'script', 9, '{}'::jsonb, 'x')",
          params: [videoId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO artifacts (video_id, kind, version, content, created_by) VALUES ($1, 'script', 9, '{}'::jsonb, 'x')",
            params: [videoId],
          },
        ],
      },
      reviews: {
        table: "reviews",
        selectSql: "SELECT id FROM reviews WHERE id = $1",
        selectParams: [reviewId],
        updateSql: "UPDATE reviews SET summary = 'hijack' WHERE id = $1",
        updateParams: [reviewId],
        deleteSql: "DELETE FROM reviews WHERE id = $1",
        deleteParams: [reviewId],
        insertForA: {
          sql: "INSERT INTO reviews (workspace_id, video_id, attempt, package_artifact_id, scores, min_score, verdict, reviewer) VALUES ($1, $2, 9, $3, '{}'::jsonb, 5, 'pass', 'x')",
          params: [videoId, pkg],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO reviews (video_id, attempt, package_artifact_id, scores, min_score, verdict, reviewer) VALUES ($1, 9, $2, '{}'::jsonb, 5, 'pass', 'x')",
            params: [videoId, pkg],
          },
        ],
      },
      publications: {
        table: "publications",
        selectSql: "SELECT id FROM publications WHERE id = $1",
        selectParams: [pubId],
        updateSql: "UPDATE publications SET status_reason = 'paused' WHERE id = $1",
        updateParams: [pubId],
        deleteSql: "DELETE FROM publications WHERE id = $1",
        deleteParams: [pubId],
        insertForA: {
          sql: "INSERT INTO publications (workspace_id, video_id, account_id, platform, idempotency_key, slot_at) VALUES ($1, $2, $3, 'instagram', 'x-cross', now())",
          params: [videoId, ig.id],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at) VALUES ($1, $2, 'instagram', 'cross-pub', now())",
            params: [videoId, ig.id],
          },
        ],
      },
      metrics: {
        table: "metrics",
        selectSql: "SELECT id FROM metrics WHERE id = $1",
        selectParams: [metricId],
        updateSql: "UPDATE metrics SET stats = '{}'::jsonb WHERE id = $1",
        updateParams: [metricId],
        deleteSql: "DELETE FROM metrics WHERE id = $1",
        deleteParams: [metricId],
        insertForA: {
          sql: "INSERT INTO metrics (workspace_id, publication_id, checkpoint, captured_at, stats) VALUES ($1, $2, '24h', now(), '{}'::jsonb)",
          params: [pubId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO metrics (publication_id, checkpoint, captured_at, stats) VALUES ($1, '24h', now(), '{}'::jsonb)",
            params: [pubId],
          },
        ],
      },
      lessons: {
        table: "lessons",
        selectSql: "SELECT id FROM lessons WHERE id = $1",
        selectParams: [lessonId],
        updateSql: "UPDATE lessons SET statement = 'hijack' WHERE id = $1",
        updateParams: [lessonId],
        deleteSql: "DELETE FROM lessons WHERE id = $1",
        deleteParams: [lessonId],
        insertForA: {
          sql: "INSERT INTO lessons (workspace_id, brand_id, mode, statement, evidence, evidence_count, status) VALUES ($1, $2, 'live', 'x', '{\"platform\":\"youtube\",\"videoIds\":[]}'::jsonb, 10, 'active')",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO lessons (brand_id, mode, statement, evidence, evidence_count, status) VALUES ($1, 'live', 'cross', '{\"platform\":\"youtube\",\"videoIds\":[]}'::jsonb, 10, 'active')",
            params: [brandId],
          },
        ],
      },
      agent_runs: {
        table: "agent_runs",
        selectSql: "SELECT id FROM agent_runs WHERE id = $1",
        selectParams: [agentRunId],
        updateSql: "UPDATE agent_runs SET error = 'hijack' WHERE id = $1",
        updateParams: [agentRunId],
        deleteSql: "DELETE FROM agent_runs WHERE id = $1",
        deleteParams: [agentRunId],
        insertForA: {
          sql: "INSERT INTO agent_runs (workspace_id, role, brand_id, mode, status) VALUES ($1, 'analyst', $2, 'fixture', 'ok')",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO agent_runs (role, brand_id, mode, status) VALUES ('analyst', $1, 'fixture', 'ok')",
            params: [brandId],
          },
          {
            sql: "INSERT INTO agent_runs (role, video_id, mode, status) VALUES ('analyst', $1, 'fixture', 'ok')",
            params: [videoId],
          },
        ],
      },
      alerts: {
        table: "alerts",
        selectSql: "SELECT id FROM alerts WHERE id = $1",
        selectParams: [alertId],
        updateSql: "UPDATE alerts SET message = 'hijack' WHERE id = $1",
        updateParams: [alertId],
        deleteSql: "DELETE FROM alerts WHERE id = $1",
        deleteParams: [alertId],
        insertForA: {
          sql: "INSERT INTO alerts (workspace_id, level, kind, message, brand_id) VALUES ($1, 'info', 'x', 'x', $2)",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO alerts (level, kind, message, brand_id) VALUES ('info', 'x', 'cross', $1)",
            params: [brandId],
          },
          {
            sql: "INSERT INTO alerts (level, kind, message, account_id) VALUES ('info', 'x', 'cross', $1)",
            params: [yt.id],
          },
          {
            sql: "INSERT INTO alerts (level, kind, message, video_id) VALUES ('info', 'x', 'cross', $1)",
            params: [videoId],
          },
        ],
      },
      system_flags: {
        table: "system_flags",
        selectSql: "SELECT key FROM system_flags WHERE key = $1",
        selectParams: [`flag-${label}`],
        updateSql: "UPDATE system_flags SET value = 'true'::jsonb WHERE key = $1",
        updateParams: [`flag-${label}`],
        deleteSql: "DELETE FROM system_flags WHERE key = $1",
        deleteParams: [`flag-${label}`],
        insertForA: {
          sql: "INSERT INTO system_flags (workspace_id, key, value) VALUES ($1, 'x-cross', 'true'::jsonb)",
          params: [],
        },
      },
      scout_reads: {
        table: "scout_reads",
        selectSql:
          "SELECT source_item_id FROM scout_reads WHERE brand_id = $1 AND source_item_id = $2",
        selectParams: [brandId, `sr-${label}`],
        updateSql:
          "UPDATE scout_reads SET source = 'reddit' WHERE brand_id = $1 AND source_item_id = $2",
        updateParams: [brandId, `sr-${label}`],
        deleteSql: "DELETE FROM scout_reads WHERE brand_id = $1 AND source_item_id = $2",
        deleteParams: [brandId, `sr-${label}`],
        insertForA: {
          sql: "INSERT INTO scout_reads (workspace_id, brand_id, day, source, source_item_id) VALUES ($1, $2, $3, 'rss', 'cross')",
          params: [brandId, day],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO scout_reads (brand_id, day, source, source_item_id) VALUES ($1, $2, 'rss', 'cross')",
            params: [brandId, day],
          },
        ],
      },
      scout_breakers: {
        table: "scout_breakers",
        selectSql: "SELECT source FROM scout_breakers WHERE brand_id = $1 AND source = 'rss'",
        selectParams: [brandId],
        updateSql: "UPDATE scout_breakers SET failures = 99 WHERE brand_id = $1 AND source = 'rss'",
        updateParams: [brandId],
        deleteSql: "DELETE FROM scout_breakers WHERE brand_id = $1 AND source = 'rss'",
        deleteParams: [brandId],
        insertForA: {
          sql: "INSERT INTO scout_breakers (workspace_id, brand_id, source, failures) VALUES ($1, $2, 'reddit', 1)",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO scout_breakers (brand_id, source, failures) VALUES ($1, 'reddit', 1)",
            params: [brandId],
          },
        ],
      },
      view_history: {
        table: "view_history",
        selectSql: "SELECT views FROM view_history WHERE candidate_id = $1",
        selectParams: [cand],
        updateSql: "UPDATE view_history SET views = 99 WHERE candidate_id = $1",
        updateParams: [cand],
        deleteSql: "DELETE FROM view_history WHERE candidate_id = $1",
        deleteParams: [cand],
        insertForA: {
          sql: "INSERT INTO view_history (workspace_id, candidate_id, polled_at, views) VALUES ($1, $2, now(), 1)",
          params: [cand],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO view_history (candidate_id, polled_at, views) VALUES ($1, now(), 1)",
            params: [cand],
          },
        ],
      },
      video_progress: {
        table: "video_progress",
        selectSql: "SELECT video_id FROM video_progress WHERE video_id = $1",
        selectParams: [videoId],
        updateSql: "UPDATE video_progress SET activity = 'hijack' WHERE video_id = $1",
        updateParams: [videoId],
        deleteSql: "DELETE FROM video_progress WHERE video_id = $1",
        deleteParams: [videoId],
        insertForA: {
          sql: "INSERT INTO video_progress (workspace_id, video_id, stage, activity) VALUES ($1, $2, 'x', 'x')",
          params: [videoId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO video_progress (video_id, stage, activity) VALUES ($1, 'x', 'cross')",
            params: [videoId],
          },
        ],
      },
      scout_polls: {
        table: "scout_polls",
        selectSql: "SELECT id FROM scout_polls WHERE id = $1",
        selectParams: [pollId],
        updateSql: "UPDATE scout_polls SET watched = 1 WHERE id = $1",
        updateParams: [pollId],
        deleteSql: "DELETE FROM scout_polls WHERE id = $1",
        deleteParams: [pollId],
        insertForA: {
          sql: "INSERT INTO scout_polls (workspace_id, brand_id, source, day, started_at, finished_at, status, fetched, new_items, refreshed_items) VALUES ($1, $2, 'rss', $3, now(), now(), 'ok', 1, 1, 0)",
          params: [brandId, day],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO scout_polls (brand_id, source, day, started_at, finished_at, status, fetched, new_items, refreshed_items) VALUES ($1, 'rss', $2, now(), now(), 'ok', 1, 1, 0)",
            params: [brandId, day],
          },
        ],
      },
      research_runs: {
        table: "research_runs",
        selectSql: "SELECT day FROM research_runs WHERE brand_id = $1 AND day = $2",
        selectParams: [brandId, day],
        updateSql:
          "UPDATE research_runs SET status = 'running', result = NULL WHERE brand_id = $1 AND day = $2",
        updateParams: [brandId, day],
        deleteSql: "DELETE FROM research_runs WHERE brand_id = $1 AND day = $2",
        deleteParams: [brandId, day],
        insertForA: {
          sql: "INSERT INTO research_runs (workspace_id, brand_id, day, status) VALUES ($1, $2, '2026-12-22', 'running')",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO research_runs (brand_id, day, status) VALUES ($1, '2026-12-22', 'running')",
            params: [brandId],
          },
        ],
      },
      review_assessments: {
        table: "review_assessments",
        selectSql: "SELECT event_id FROM review_assessments WHERE event_id = $1",
        selectParams: [eventRow],
        updateSql:
          "UPDATE review_assessments SET assessment = '{\"x\":1}'::jsonb WHERE event_id = $1",
        updateParams: [eventRow],
        deleteSql: "DELETE FROM review_assessments WHERE event_id = $1",
        deleteParams: [eventRow],
        insertForA: {
          sql: "INSERT INTO review_assessments (workspace_id, event_id, package_id, assessment) VALUES ($1, $2, $3, '{}'::jsonb)",
          params: [eventRow, pkg],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO review_assessments (event_id, package_id, assessment) VALUES ($1, $2, '{}'::jsonb)",
            params: [eventRow, pkg],
          },
        ],
      },
      publishing_waits: {
        table: "publishing_waits",
        selectSql: "SELECT video_id FROM publishing_waits WHERE video_id = $1",
        selectParams: [videoId],
        updateSql: "UPDATE publishing_waits SET waiting_for = 'dispatch' WHERE video_id = $1",
        updateParams: [videoId],
        deleteSql: "DELETE FROM publishing_waits WHERE video_id = $1",
        deleteParams: [videoId],
        insertForA: {
          sql: "INSERT INTO publishing_waits (workspace_id, video_id, mode, waiting_for) VALUES ($1, $2, 'dry_run', 'dispatch')",
          params: [videoId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO publishing_waits (video_id, mode, waiting_for) VALUES ($1, 'dry_run', 'dispatch')",
            params: [videoId],
          },
        ],
      },
      learning_experiments: {
        table: "learning_experiments",
        selectSql: "SELECT id FROM learning_experiments WHERE id = $1",
        selectParams: [expId],
        updateSql: "UPDATE learning_experiments SET metric = 'likes' WHERE id = $1",
        updateParams: [expId],
        deleteSql: "DELETE FROM learning_experiments WHERE id = $1",
        deleteParams: [expId],
        insertForA: {
          sql: "INSERT INTO learning_experiments (workspace_id, brand_id, mode, platform, variable, metric, arms, started_at) VALUES ($1, $2, 'live', 'youtube', 'length', 'views', '[]'::jsonb, now())",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO learning_experiments (brand_id, mode, platform, variable, metric, arms, started_at) VALUES ($1, 'live', 'youtube', 'length', 'views', '[]'::jsonb, now())",
            params: [brandId],
          },
        ],
      },
      performance_runs: {
        table: "performance_runs",
        selectSql: "SELECT batch FROM performance_runs WHERE brand_id = $1 AND batch = $2",
        selectParams: [brandId, `batch-${label}`],
        updateSql:
          "UPDATE performance_runs SET outcome = '{\"x\":1}'::jsonb WHERE brand_id = $1 AND batch = $2",
        updateParams: [brandId, `batch-${label}`],
        deleteSql: "DELETE FROM performance_runs WHERE brand_id = $1 AND batch = $2",
        deleteParams: [brandId, `batch-${label}`],
        insertForA: {
          sql: "INSERT INTO performance_runs (workspace_id, brand_id, mode, batch, outcome) VALUES ($1, $2, 'dry_run', 'cross', '{}'::jsonb)",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO performance_runs (brand_id, mode, batch, outcome) VALUES ($1, 'dry_run', 'cross', '{}'::jsonb)",
            params: [brandId],
          },
        ],
      },
      media_owners: {
        table: "media_owners",
        selectSql: "SELECT digest FROM media_owners WHERE digest = $1",
        selectParams: [mediaDigest],
        updateSql: "UPDATE media_owners SET digest = 'hijack' WHERE digest = $1",
        updateParams: [mediaDigest],
        deleteSql: "DELETE FROM media_owners WHERE digest = $1",
        deleteParams: [mediaDigest],
        insertForA: {
          sql: "INSERT INTO media_owners (workspace_id, digest, brand_id) VALUES ($1, 'cross-digest', $2)",
          params: [brandId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO media_owners (digest, brand_id) VALUES ('cross-digest', $1)",
            params: [brandId],
          },
        ],
      },
      daily_videos: {
        table: "daily_videos",
        selectSql: "SELECT video_id FROM daily_videos WHERE video_id = $1",
        selectParams: [videoId],
        updateSql: "UPDATE daily_videos SET capacity = 99 WHERE video_id = $1",
        updateParams: [videoId],
        deleteSql: "DELETE FROM daily_videos WHERE video_id = $1",
        deleteParams: [videoId],
        insertForA: {
          sql: "INSERT INTO daily_videos (workspace_id, video_id, brand_id, day, capacity, claimed) VALUES ($1, $2, $3, $4, 1, false)",
          params: [videoId, brandId, day],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO daily_videos (video_id, brand_id, day, capacity, claimed) VALUES ($1, $2, $3, 1, false)",
            params: [videoId, brandId, day],
          },
        ],
      },
      variant_tests: {
        table: "variant_tests",
        selectSql: "SELECT id FROM variant_tests WHERE id = $1",
        selectParams: [variantTestId],
        updateSql: "UPDATE variant_tests SET minutes = 99 WHERE id = $1",
        updateParams: [variantTestId],
        deleteSql: "DELETE FROM variant_tests WHERE id = $1",
        deleteParams: [variantTestId],
        insertForA: {
          sql: "INSERT INTO variant_tests (workspace_id, brand_id, mode, publication_id, series, kind, variants, minutes, created_at) VALUES ($1, $2, 'dry_run', $3, 'cross', 'cover', '[\"a\",\"b\"]'::jsonb, 60, now())",
          params: [brandId, pubId],
        },
        crossFkFromB: [
          {
            sql: "INSERT INTO variant_tests (brand_id, mode, publication_id, series, kind, variants, minutes, created_at) VALUES ($1, 'dry_run', $2, 'cross', 'cover', '[\"a\",\"b\"]'::jsonb, 60, now())",
            params: [brandId, pubId],
          },
        ],
      },
    },
  };
}

describe("catalog coverage", () => {
  it("enforces tenancy, forced RLS, composite FKs, invoker views, and studio_app privileges", async () => {
    const two = await createTwoWorkspaces();
    try {
      expect(await tenancyCoverageProblems(two.admin)).toEqual([]);

      // Negative proof: a bare table added by a future migration fails the coverage check.
      await two.admin.exec("CREATE TABLE sneaky_unscoped (id uuid PRIMARY KEY)");
      const problems = await tenancyCoverageProblems(two.admin);
      expect(problems.some((p) => p.includes("sneaky_unscoped"))).toBe(true);
    } finally {
      await two.close();
    }
  });
});

describe("workspace isolation under studio_app", () => {
  it("isolates every tenant table, blocks cross-workspace writes and FKs, and keeps unbound dark", async () => {
    const two = await createTwoWorkspaces();
    try {
      for (const handle of [two.a.db, two.b.db, two.unbound]) {
        const who = (await handle.query<{ u: string }>("SELECT current_user AS u")).rows[0]!.u;
        expect(who).toBe("studio_app");
      }

      const worldA = await seedTenantWorld(two.a.db, two.a.brandId, "alpha");
      const worldB = await seedTenantWorld(two.b.db, two.b.brandId, "beta");

      // Every tenant table in the catalog must have an isolation case.
      const catalogTenants = (await listPublicTables(two.admin)).filter((t) => !SERVICE_SET.has(t));
      expect(Object.keys(worldA.cases).sort()).toEqual(catalogTenants);

      for (const tbl of catalogTenants) {
        const cA = worldA.cases[tbl]!;
        const cB = worldB.cases[tbl]!;

        // A sees its own row; B sees its own row and none of A's rows.
        expect((await two.a.db.query(cA.selectSql, cA.selectParams)).rows.length, `${tbl} A`).toBe(
          1,
        );
        expect((await two.b.db.query(cB.selectSql, cB.selectParams)).rows.length, `${tbl} B`).toBe(
          1,
        );
        expect(
          (await two.b.db.query(cA.selectSql, cA.selectParams)).rows,
          `${tbl} B reads A`,
        ).toEqual([]);

        // B cannot update or delete A's row (0 rows affected).
        expect(
          (await two.b.db.query(cA.updateSql, cA.updateParams)).rowCount,
          `${tbl} B updates A`,
        ).toBe(0);
        expect(
          (await two.b.db.query(cA.deleteSql, cA.deleteParams)).rowCount,
          `${tbl} B deletes A`,
        ).toBe(0);

        // A's row is still present.
        expect(
          (await two.a.db.query(cA.selectSql, cA.selectParams)).rows.length,
          `${tbl} A intact`,
        ).toBe(1);

        // B cannot insert a row naming workspace A. Use B's own valid parents for tables
        // with BEFORE INSERT triggers so RLS WITH CHECK itself is what refuses the write.
        let insertForASql = cB.insertForA.sql;
        let insertParams: readonly unknown[] =
          tbl === "brands"
            ? [two.a.workspaceId, "evil-slug"]
            : [two.a.workspaceId, ...cB.insertForA.params];
        if (tbl === "lessons") {
          insertForASql =
            "INSERT INTO lessons (workspace_id, brand_id, mode, statement, evidence, evidence_count, status) VALUES ($1, $2, 'dry_run', 'x', $3::jsonb, 10, 'retired')";
          insertParams = [
            two.a.workspaceId,
            two.b.brandId,
            JSON.stringify({ platform: "youtube", videoIds: worldB.ids.lessonVideoIds }),
          ];
        }
        await expect(
          two.b.db.query(insertForASql, insertParams),
          `${tbl} B inserts naming A`,
        ).rejects.toThrow(/row-level security/i);

        // B cannot insert a row in B pointing at A's parent id.
        for (const fkCase of cA.crossFkFromB ?? []) {
          await expect(
            two.b.db.query(fkCase.sql, fkCase.params),
            `${tbl} cross-workspace FK`,
          ).rejects.toThrow();
        }

        // Unbound handle reads nothing and writes nothing.
        expect(
          (await two.unbound.query(`SELECT 1 FROM ${tbl}`)).rows,
          `${tbl} unbound read`,
        ).toEqual([]);
        await expect(
          two.unbound.query(
            cA.insertForA.sql,
            tbl === "brands"
              ? [two.a.workspaceId, "evil-slug"]
              : [two.a.workspaceId, ...cA.insertForA.params],
          ),
          `${tbl} unbound write`,
        ).rejects.toThrow(/row-level security|null|evidence|review|package/i);
      }

      // Cross-workspace FK checks specifically on publications (video, account, package, render, media_digest)
      // and daily_videos (research_runs composite FK).
      await expect(
        two.b.db.query(
          `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at, media_digest)
           VALUES ($1, $2, 'instagram', 'cross-digest-pub', now(), $3)`,
          [worldB.ids.videoId, worldB.ids.igId, worldA.ids.mediaDigest],
        ),
      ).rejects.toThrow();
      await expect(
        two.b.db.query(
          `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at, package_id)
           VALUES ($1, $2, 'instagram', 'cross-pkg-pub', now(), $3)`,
          [worldB.ids.videoId, worldB.ids.igId, worldA.ids.packageId],
        ),
      ).rejects.toThrow();

      // styles: built-in styles readable by all and writable by none; custom style isolated.
      expect(
        (await two.unbound.query("SELECT id FROM styles WHERE id = $1", [NEWS_STYLE_ID])).rows,
      ).toHaveLength(1);
      expect(
        (await two.b.db.query("SELECT id FROM styles WHERE id = $1", [NEWS_STYLE_ID])).rows,
      ).toHaveLength(1);
      await expect(
        two.a.db.query(
          "INSERT INTO styles (workspace_id, slug, name, spec) VALUES (NULL, 'evil-builtin', 'Evil', '{}'::jsonb)",
        ),
      ).rejects.toThrow(/row-level security/i);
      await expect(
        two.a.db.query("UPDATE styles SET name = 'hijack' WHERE id = $1", [NEWS_STYLE_ID]),
      ).resolves.toMatchObject({ rowCount: 0 });
      await expect(
        two.a.db.query("DELETE FROM styles WHERE id = $1", [NEWS_STYLE_ID]),
      ).resolves.toMatchObject({ rowCount: 0 });
      expect(
        (await two.b.db.query("SELECT id FROM styles WHERE id = $1", [worldA.ids.styleId])).rows,
      ).toEqual([]);
      await expect(
        two.b.db.query("INSERT INTO brand_styles (brand_id, style_id) VALUES ($1, $2)", [
          two.b.brandId,
          worldA.ids.styleId,
        ]),
      ).rejects.toThrow(/style does not belong to this workspace/i);
      await expect(
        two.b.db.query("INSERT INTO videos (brand_id, style_id, topic) VALUES ($1, $2, 'x')", [
          two.b.brandId,
          worldA.ids.styleId,
        ]),
      ).rejects.toThrow(/style does not belong to this workspace/i);

      // security_invoker views only show the bound workspace's rows.
      await two.a.db.query(
        "UPDATE publications SET status = 'held', status_reason = 'paused' WHERE id = $1",
        [worldA.ids.publicationId],
      );
      expect(
        (
          await two.a.db.query("SELECT video_id FROM delivery_holds WHERE video_id = $1", [
            worldA.ids.videoId,
          ])
        ).rows,
      ).toHaveLength(1);
      expect(
        (
          await two.b.db.query("SELECT video_id FROM delivery_holds WHERE video_id = $1", [
            worldA.ids.videoId,
          ])
        ).rows,
      ).toEqual([]);
      expect((await two.unbound.query("SELECT video_id FROM delivery_holds")).rows).toEqual([]);
      expect(
        (
          await two.a.db.query("SELECT brand_id FROM research_daily WHERE brand_id = $1", [
            two.a.brandId,
          ])
        ).rows,
      ).toHaveLength(1);
      expect(
        (
          await two.b.db.query("SELECT brand_id FROM research_daily WHERE brand_id = $1", [
            two.a.brandId,
          ])
        ).rows,
      ).toEqual([]);
      expect((await two.unbound.query("SELECT brand_id FROM research_daily")).rows).toEqual([]);

      // Per-workspace unique keys allow identical keys in A and B.
      expect((await two.a.db.query("SELECT slug FROM brands")).rows).toEqual([{ slug: "demo" }]);
      expect((await two.b.db.query("SELECT slug FROM brands")).rows).toEqual([{ slug: "demo" }]);
      await two.a.db.query(
        "INSERT INTO media_owners (digest, brand_id) VALUES ('shared-digest', $1)",
        [two.a.brandId],
      );
      await two.b.db.query(
        "INSERT INTO media_owners (digest, brand_id) VALUES ('shared-digest', $1)",
        [two.b.brandId],
      );
      await two.a.db.query(
        "INSERT INTO topic_locks (topic_key, brand_id, expires_at) VALUES ('shared-topic', $1, now() + interval '1 day')",
        [two.a.brandId],
      );
      await two.b.db.query(
        "INSERT INTO topic_locks (topic_key, brand_id, expires_at) VALUES ('shared-topic', $1, now() + interval '1 day')",
        [two.b.brandId],
      );
      await two.a.db.query(
        "INSERT INTO alerts (level, kind, message, dedupe_key) VALUES ('info', 'k', 'm', 'shared-dedupe')",
      );
      await two.b.db.query(
        "INSERT INTO alerts (level, kind, message, dedupe_key) VALUES ('info', 'k', 'm', 'shared-dedupe')",
      );
      await two.a.db.query(
        `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at)
         VALUES ($1, $2, 'instagram', 'shared-idem', now() + interval '2 days')`,
        [worldA.ids.videoId, worldA.ids.igId],
      );
      await two.b.db.query(
        `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at)
         VALUES ($1, $2, 'instagram', 'shared-idem', now() + interval '2 days')`,
        [worldB.ids.videoId, worldB.ids.igId],
      );
      await setPublishingPaused(two.b.db, true, NOW);
      expect(await publishingPaused(two.a.db)).toBe(false);
      expect(await publishingPaused(two.b.db)).toBe(true);
      expect(await publishingPaused(two.unbound)).toBe(true);

      // accounts (platform, external_id) stays global across workspaces.
      await expect(
        two.b.db.query("UPDATE accounts SET external_id = $2 WHERE id = $1", [
          worldB.ids.ytId,
          "yt-alpha",
        ]),
      ).rejects.toThrow(/unique|duplicate/i);

      // workspaces and memberships RLS.
      const sharedUser = UserId.parse("shared-user");
      await addMembership(two.admin, {
        workspaceId: two.a.workspaceId,
        userId: sharedUser,
        role: "viewer",
      });
      await addMembership(two.admin, {
        workspaceId: two.b.workspaceId,
        userId: sharedUser,
        role: "editor",
      });
      expect(await listMemberships(two.a.db)).toEqual([
        { workspaceId: two.a.workspaceId, userId: sharedUser, role: "viewer" },
        { workspaceId: two.a.workspaceId, userId: two.a.userId, role: "owner" },
      ]);
      expect(await listMemberships(two.unbound)).toEqual([]);
      const sharedInA = forWorkspace(two.unbound, two.a.workspaceId, sharedUser);
      expect(await listMemberships(sharedInA)).toEqual([
        { workspaceId: two.a.workspaceId, userId: sharedUser, role: "viewer" },
        { workspaceId: two.a.workspaceId, userId: two.a.userId, role: "owner" },
        { workspaceId: two.b.workspaceId, userId: sharedUser, role: "editor" },
      ]);
      expect(
        (await sharedInA.query<{ id: string }>("SELECT id FROM workspaces ORDER BY id")).rows.map(
          (r) => r.id,
        ),
      ).toEqual([two.a.workspaceId, two.b.workspaceId]);
      expect((await two.unbound.query("SELECT id FROM workspaces")).rows).toEqual([]);
      await expect(two.a.db.query("INSERT INTO workspaces (name) VALUES ('hack')")).rejects.toThrow(
        /permission denied/i,
      );
      await expect(
        two.a.db.query(
          "INSERT INTO memberships (workspace_id, user_id, role) VALUES ($1, 'u', 'owner')",
          [two.a.workspaceId],
        ),
      ).rejects.toThrow(/permission denied/i);

      // quota_ledger: youtube_project is service-wide, instagram_account is per workspace.
      await recordSpend(
        two.a.db,
        { scope: "youtube_project", id: "default" },
        "videos.insert",
        "ref-a",
        1,
        NOW,
      );
      await recordSpend(
        two.a.db,
        { scope: "instagram_account", id: worldA.ids.igId },
        "post",
        "ref-ig-a",
        1,
        NOW,
      );
      expect(
        (await quotaUsed(two.b.db, { scope: "youtube_project", id: "default" }, NOW)).uploads,
      ).toBe(1);
      expect(
        (await quotaUsed(two.b.db, { scope: "instagram_account", id: worldA.ids.igId }, NOW)).units,
      ).toBe(0);
      await expect(
        two.b.db.query(
          `INSERT INTO quota_ledger (workspace_id, scope, scope_id, kind, units, ref, at)
           VALUES ($1, 'youtube_project', 'default', 'videos.insert', 1, 'forged', now())`,
          [two.a.workspaceId],
        ),
      ).rejects.toThrow(/row-level security/i);
    } finally {
      await two.close();
    }
  });
});

describe("service_flags, openDb surfaces, and transaction-local binding", () => {
  it("moves worker heartbeats to service_flags and fails closed on servicePublishingPaused", async () => {
    const db = await openEmbedded();
    try {
      await migrate(db);
      const desktop = forWorkspace(db, LOCAL_WORKSPACE_ID, LOCAL_OWNER_USER_ID);
      await seedDemo(desktop);
      expect(await servicePublishingPaused(desktop)).toBe(true);
      await desktop.query(
        "INSERT INTO service_flags (key, value) VALUES ('publishing_paused', '{\"bad\":1}'::jsonb)",
      );
      expect(await servicePublishingPaused(desktop)).toBe(true);
      await setServicePublishingPaused(desktop, false, NOW);
      expect(await servicePublishingPaused(desktop)).toBe(false);
      await setServicePublishingPaused(desktop, true, NOW);
      expect(await servicePublishingPaused(desktop)).toBe(true);

      await publisherHeartbeat(desktop, "dry_run", NOW);
      expect(
        (await desktop.query("SELECT key FROM system_flags WHERE key LIKE 'publisher_heartbeat:%'"))
          .rows,
      ).toEqual([]);
      expect((await readSignals(desktop, "dry_run")).heartbeat).toEqual(NOW);
      expect((await readLiveStamp(desktop, "dry_run")).heartbeat).toEqual(NOW);

      // Per-workspace kill switch stays separate.
      expect(await publishingPaused(desktop)).toBe(false);
      await setPublishingPaused(desktop, true, NOW);
      expect(await publishingPaused(desktop)).toBe(true);
    } finally {
      await db.close();
    }
  });

  it("lets a workspace record a heartbeat but never touch the service-wide switch", async () => {
    const two = await createTwoWorkspaces();
    try {
      const { db } = two.a;
      await publisherHeartbeat(db, "dry_run", NOW);
      await publisherHeartbeat(db, "dry_run", NOW);
      await expect(
        db.query("INSERT INTO service_flags (key,value) VALUES ('publishing_paused','false')"),
      ).rejects.toThrow(/row-level security/);
      await setServicePublishingPaused(two.admin, true, NOW);
      expect(await servicePublishingPaused(two.b.db)).toBe(true);
      await expect(
        db.query("INSERT INTO service_flags (key,value) VALUES ('other','false')"),
      ).rejects.toThrow(/row-level security/);
      await db.query("UPDATE service_flags SET value='false' WHERE key='publishing_paused'");
      expect(await servicePublishingPaused(db)).toBe(true);
      await expect(db.query("DELETE FROM service_flags")).rejects.toThrow(/permission denied/);
    } finally {
      await two.close();
    }
  });

  it("binds desktop to the local workspace and keeps hosted unbound under studio_app", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mu1-surface-"));
    const dbPath = join(dir, "pg");
    const serverUrl = process.env.STUDIO_TEST_DATABASE_URL;
    let url: string | undefined;
    let dropPg: (() => Promise<void>) | undefined;
    if (serverUrl) {
      const name = `studio_surf_${randomUUID().replaceAll("-", "")}`;
      const admin = connectPostgres(serverUrl);
      await admin.exec(`CREATE DATABASE ${name}`);
      await admin.close();
      const parsed = new URL(serverUrl);
      parsed.pathname = `/${name}`;
      url = parsed.toString();
      dropPg = async () => {
        const cleanup = connectPostgres(serverUrl);
        await cleanup.exec(`DROP DATABASE ${name} WITH (FORCE)`);
        await cleanup.close();
      };
    }

    try {
      const desktop = await openDb({ databaseUrl: url, embeddedDir: dbPath });
      try {
        await migrate(desktop);
        await seedDemo(desktop);
        expect((await desktop.query<{ u: string }>("SELECT current_user AS u")).rows[0]!.u).toBe(
          "studio_app",
        );
        expect(
          (await desktop.query("SELECT id FROM brands WHERE id = $1", [DEMO_BRAND_ID])).rows,
        ).toHaveLength(1);
        expect((await desktop.query("SELECT id FROM workspaces")).rows).toEqual([
          { id: LOCAL_WORKSPACE_ID },
        ]);
      } finally {
        await desktop.close();
      }

      const hosted = await openDb({ databaseUrl: url, embeddedDir: dbPath, surface: "hosted" });
      try {
        expect((await hosted.query<{ u: string }>("SELECT current_user AS u")).rows[0]!.u).toBe(
          "studio_app",
        );
        // The same start a hosted server makes, which adds nothing to any workspace.
        await migrate(hosted);
        await seedDemo(hosted, "hosted");
        expect((await hosted.query("SELECT id FROM brands")).rows).toEqual([]);
        await expect(
          hosted.query(
            "INSERT INTO brands (slug, name, language, profile) VALUES ('x', 'X', 'en', '{}'::jsonb)",
          ),
        ).rejects.toThrow(/row-level security|null/i);

        // Wrapping hosted with forWorkspace scopes only that call and never leaks onto hosted.
        const bound = forWorkspace(hosted, LOCAL_WORKSPACE_ID, LOCAL_OWNER_USER_ID);
        expect((await bound.query("SELECT id FROM brands")).rows).toHaveLength(1);
        expect((await hosted.query("SELECT id FROM brands")).rows).toEqual([]);
        await expect(
          bound.transaction(async (tx) => {
            await tx.query("SELECT set_config('studio.test_err', '1', true)");
            throw new Error("rollback");
          }),
        ).rejects.toThrow("rollback");
        expect((await hosted.query("SELECT id FROM brands")).rows).toEqual([]);
      } finally {
        await hosted.close();
      }
    } finally {
      if (dropPg) await dropPg();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("migration preserves every pre-migration row", () => {
  it("moves all data into the first workspace with identical counts and digests", async () => {
    const preDir = await mkdtemp(join(tmpdir(), "mu1-pre-"));
    for (const file of await readdir(MIGRATIONS_DIR)) {
      if (/^\d{4}_/.test(file) && file < "0023_") {
        await copyFile(join(MIGRATIONS_DIR, file), join(preDir, file));
      }
    }

    const serverUrl = process.env.STUDIO_TEST_DATABASE_URL;
    let db: Db;
    let cleanup = () => db.close();
    if (serverUrl) {
      const name = `studio_mig_${randomUUID().replaceAll("-", "")}`;
      const admin = connectPostgres(serverUrl);
      await admin.exec(`CREATE DATABASE ${name}`);
      await admin.close();
      const parsed = new URL(serverUrl);
      parsed.pathname = `/${name}`;
      db = connectPostgres(parsed.toString());
      cleanup = async () => {
        await db.close();
        const drop = connectPostgres(serverUrl);
        await drop.exec(`DROP DATABASE ${name} WITH (FORCE)`);
        await drop.close();
      };
    } else {
      db = await openEmbedded();
    }

    try {
      await migrate(db, preDir);
      // Seed the demo styles and brand on the pre-mu1 schema, then fill every single table.
      const preStyleId = "11111111-0000-4000-8000-000000000011";
      const preBrandId = BrandId.parse("11111111-0000-4000-8000-000000000001");
      await db.query(
        "INSERT INTO styles (id, slug, name, description, spec) VALUES ($1, 'news-in-24-hours', 'News', 'desc', '{}'::jsonb)",
        [preStyleId],
      );
      await db.query(
        "INSERT INTO brands (id, slug, name, language, profile) VALUES ($1, 'demo', 'Demo', 'en', '{}'::jsonb)",
        [preBrandId],
      );
      await db.query("INSERT INTO brand_styles (brand_id, style_id) VALUES ($1, $2)", [
        preBrandId,
        preStyleId,
      ]);
      const yt = (
        await db.query<{ id: string }>(
          "INSERT INTO accounts (brand_id, platform, external_id) VALUES ($1, 'youtube', 'UC-pre') RETURNING id",
          [preBrandId],
        )
      ).rows[0]!.id;
      const cand = (
        await db.query<{ id: string }>(
          "INSERT INTO candidates (brand_id, source, source_item_id, url, title) VALUES ($1, 'rss', 'pre-1', 'https://example.com', 'Pre') RETURNING id",
          [preBrandId],
        )
      ).rows[0]!.id;
      const { videoId } = await createVideo(
        db,
        {
          brandId: preBrandId,
          candidateId: CandidateId.parse(cand),
          styleId: StyleId.parse(preStyleId),
          topic: "Pre video",
        },
        { actor: "test", at: NOW },
      );
      const eventId = (
        await db.query<{ id: number }>(
          "SELECT id FROM video_events WHERE video_id = $1 ORDER BY id LIMIT 1",
          [videoId],
        )
      ).rows[0]!.id;
      await applyVideoEvent(db, videoId, { type: "topic_approved" }, { actor: "test", at: NOW });
      await applyVideoEvent(db, videoId, { type: "script_written" }, { actor: "test", at: NOW });
      await applyVideoEvent(db, videoId, { type: "scenes_planned" }, { actor: "test", at: NOW });
      await applyVideoEvent(db, videoId, { type: "render_completed" }, { actor: "test", at: NOW });
      await applyVideoEvent(db, videoId, { type: "package_built" }, { actor: "test", at: NOW });
      await recordTestReview(db, videoId, PASSING_SCORES, "dry_run");
      const pkg = (
        await db.query<{ id: string }>(
          "SELECT id FROM artifacts WHERE video_id = $1 AND kind = 'package' ORDER BY version DESC LIMIT 1",
          [videoId],
        )
      ).rows[0]!.id;
      await applyVideoEvent(db, videoId, { type: "review_passed" }, { actor: "test", at: NOW });
      await db.query(
        "INSERT INTO topic_locks (topic_key, brand_id, video_id, embedding, expires_at) VALUES ('pre-topic', $1, $2, $3::vector, $4)",
        [preBrandId, videoId, UNIT_VEC, new Date("2026-12-30T00:00:00Z")],
      );
      await db.query("INSERT INTO media_owners (digest, brand_id) VALUES ('pre-digest', $1)", [
        preBrandId,
      ]);
      const pubId = (
        await db.query<{ id: string }>(
          `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at, status, published_at, media_digest)
           VALUES ($1, $2, 'youtube', 'pre-pub', $3, 'confirmed', $3, 'pre-digest') RETURNING id`,
          [videoId, yt, NOW],
        )
      ).rows[0]!.id;
      await db.query(
        "INSERT INTO metrics (publication_id, checkpoint, captured_at, stats) VALUES ($1, '7d', $2, '{\"views\":10}'::jsonb)",
        [pubId, new Date(NOW.getTime() + 168 * 3600_000)],
      );
      // Prepare 10 measured videos for lessons trigger.
      const lvIds: string[] = [];
      for (let i = 0; i < 10; i++) {
        const lv = await createVideoAt(db, "scheduled", {
          brandId: preBrandId,
          topic: `Pre lesson ${i}`,
        });
        const lslot = new Date(NOW.getTime() + (i + 1) * 86_400_000);
        const lpub = (
          await db.query<{ id: string }>(
            `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at, status, mode, published_at)
             VALUES ($1, $2, 'youtube', $3, $4, 'confirmed', 'dry_run', $4) RETURNING id`,
            [lv, yt, `pre-lpub-${i}`, lslot],
          )
        ).rows[0]!.id;
        await db.query(
          "INSERT INTO metrics (publication_id, checkpoint, captured_at, stats) VALUES ($1, '7d', $2, '{\"views\":10}'::jsonb)",
          [lpub, new Date(lslot.getTime() + 168 * 3600_000)],
        );
        await applyVideoEvent(db, lv, { type: "publish_confirmed" }, { actor: "test", at: NOW });
        await applyVideoEvent(db, lv, { type: "metrics_collected" }, { actor: "test", at: NOW });
        lvIds.push(lv);
      }
      await db.query(
        `INSERT INTO lessons (brand_id, mode, statement, evidence, evidence_count, status)
         VALUES ($1, 'dry_run', 'Pre lesson', $2::jsonb, 10, 'retired')`,
        [preBrandId, JSON.stringify({ platform: "youtube", videoIds: lvIds })],
      );
      await db.query(
        "INSERT INTO quota_ledger (scope, scope_id, kind, units, ref, at) VALUES ('youtube_project', 'default', 'videos.insert', 1, 'pre-ref', $1)",
        [NOW],
      );
      await db.query(
        "INSERT INTO agent_runs (role, brand_id, video_id, mode, status) VALUES ('writer', $1, $2, 'fixture', 'ok')",
        [preBrandId, videoId],
      );
      await db.query(
        "INSERT INTO alerts (level, kind, message, brand_id, dedupe_key) VALUES ('info', 'k', 'Pre alert', $1, 'pre-dedupe')",
        [preBrandId],
      );
      await db.query(
        "INSERT INTO system_flags (key, value, updated_at) VALUES ('publisher_heartbeat:dry_run', $1::jsonb, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at",
        [JSON.stringify(NOW.toISOString()), NOW],
      );
      await db.query(
        "INSERT INTO scout_reads (brand_id, day, source, source_item_id) VALUES ($1, '2026-12-21', 'rss', 'pre-sr')",
        [preBrandId],
      );
      await db.query(
        "INSERT INTO scout_breakers (brand_id, source, failures) VALUES ($1, 'rss', 2)",
        [preBrandId],
      );
      await db.query(
        "INSERT INTO view_history (candidate_id, polled_at, views) VALUES ($1, $2, 99)",
        [cand, NOW],
      );
      await db.query(
        "INSERT INTO video_progress (video_id, stage, activity) VALUES ($1, 'writer', 'Pre work')",
        [videoId],
      );
      await db.query(
        "INSERT INTO scout_polls (brand_id, source, day, started_at, finished_at, status, fetched, new_items, refreshed_items) VALUES ($1, 'rss', '2026-12-21', $2, $2, 'ok', 3, 2, 1)",
        [preBrandId, NOW],
      );
      await db.query(
        "INSERT INTO research_runs (brand_id, day, status, result) VALUES ($1, '2026-12-21', 'done', '{}'::jsonb)",
        [preBrandId],
      );
      await db.query(
        "INSERT INTO review_assessments (event_id, package_id, assessment) VALUES ($1, $2, '{}'::jsonb)",
        [eventId, pkg],
      );
      await db.query(
        "INSERT INTO publishing_waits (video_id, mode, waiting_for) VALUES ($1, 'dry_run', 'operator')",
        [videoId],
      );
      await db.query(
        "INSERT INTO learning_experiments (brand_id, mode, platform, variable, metric, arms, started_at) VALUES ($1, 'dry_run', 'youtube', 'hook_style', 'views', '[]'::jsonb, $2)",
        [preBrandId, NOW],
      );
      await db.query(
        "INSERT INTO performance_runs (brand_id, mode, batch, outcome) VALUES ($1, 'dry_run', 'pre-batch', '{}'::jsonb)",
        [preBrandId],
      );
      await db.query("INSERT INTO research_windows (bucket, retry_at) VALUES ('pre-bucket', $1)", [
        NOW,
      ]);
      await db.query(
        "INSERT INTO daily_videos (video_id, brand_id, day, capacity, claimed) VALUES ($1, $2, '2026-12-21', 1, true)",
        [videoId, preBrandId],
      );
      await db.query(
        "INSERT INTO variant_tests (brand_id, mode, publication_id, series, kind, variants, minutes, created_at) VALUES ($1, 'dry_run', $2, 'pre-s', 'cover', '[\"a\",\"b\"]'::jsonb, 30, $3)",
        [preBrandId, pubId, NOW],
      );

      // Snapshot every pre-migration table (minus schema_migrations).
      const preTables = (await listPublicTables(db)).filter((t) => t !== "schema_migrations");
      const snapshot = async (tbl: string, where = "") => {
        const { rows } = await db.query<{ row_json: Record<string, unknown> }>(
          `SELECT to_jsonb(t) - 'workspace_id' AS row_json FROM ${tbl} t ${where}`,
        );
        const lines = rows.map((r) => JSON.stringify(r.row_json)).sort();
        const digest = createHash("sha256").update(lines.join("\n")).digest("hex");
        return { count: lines.length, digest };
      };

      const before = new Map<string, { count: number; digest: string }>();
      for (const tbl of preTables) {
        const snap = await snapshot(tbl);
        expect(snap.count, `${tbl} must be populated pre-migration`).toBeGreaterThan(0);
        before.set(tbl, snap);
      }
      const beforeFlagsNonHb = await snapshot(
        "system_flags",
        "WHERE key NOT LIKE 'publisher_heartbeat:%'",
      );
      const beforeFlagsHb = await snapshot(
        "system_flags",
        "WHERE key LIKE 'publisher_heartbeat:%'",
      );

      // Apply 0023_mu1_workspaces.sql alone: later migrations may change what a row holds.
      await copyFile(
        join(MIGRATIONS_DIR, "0023_mu1_workspaces.sql"),
        join(preDir, "0023_mu1_workspaces.sql"),
      );
      const applied = await migrate(db, preDir);
      expect(applied).toEqual(["0023_mu1_workspaces.sql"]);

      for (const tbl of preTables) {
        if (tbl === "system_flags") {
          expect(await snapshot("system_flags"), "system_flags non-heartbeat").toEqual(
            beforeFlagsNonHb,
          );
          expect(await snapshot("service_flags"), "service_flags heartbeat").toEqual(beforeFlagsHb);
          continue;
        }
        expect(await snapshot(tbl), tbl).toEqual(before.get(tbl));
        if (tbl === "styles") {
          const nonNull = await db.query("SELECT 1 FROM styles WHERE workspace_id IS NOT NULL");
          expect(nonNull.rows).toEqual([]);
        } else if (tbl !== "research_windows") {
          const wrongWs = await db.query(
            `SELECT 1 FROM ${tbl} WHERE workspace_id IS DISTINCT FROM $1`,
            [LOCAL_WORKSPACE_ID],
          );
          expect(wrongWs.rows, `${tbl} workspace_id`).toEqual([]);
        }
      }

      expect(await tenancyCoverageProblems(db)).toEqual([]);
      expect((await db.query("SELECT id FROM workspaces")).rows).toEqual([
        { id: LOCAL_WORKSPACE_ID },
      ]);
      expect(await listMemberships(db)).toEqual([
        { workspaceId: LOCAL_WORKSPACE_ID, userId: LOCAL_OWNER_USER_ID, role: "owner" },
      ]);
    } finally {
      await cleanup();
      await rm(preDir, { recursive: true, force: true });
    }
  });
});
