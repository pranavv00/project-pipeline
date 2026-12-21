# mu1-tenancy report

Continued from the uncommitted worktree changes left by an earlier run (`git` is blocked in this sandbox because `.git` points outside the workspace, so all changes are left uncommitted in the working tree).

## Files changed

- `packages/core/src/ids.ts` — Added branded `WorkspaceId` (UUID), `UserId` (non-empty opaque text), and `Role` (`owner` | `editor` | `viewer`).
- `packages/core/src/config.ts` — Added `Surface` (`desktop` | `hosted`) and `STUDIO_SURFACE` defaulting to `desktop`, exposed as `config.surface`.
- `packages/core/test/config-log.test.ts` — Added tests for `STUDIO_SURFACE` parsing/defaults and `WorkspaceId` / `UserId` / `Role` validation.
- `.env.example` — Added `STUDIO_SURFACE=desktop` with description (required by `packages/core/test/env-example.test.ts`).
- `packages/db/migrations/0023_mu1_workspaces.sql` — Creates `workspaces`, `memberships`, and `service_flags`; seeds `00000000-0000-4000-8000-000000000001` (`Local Studio`) and `local-owner`; moves `publisher_heartbeat:*` rows to `service_flags`; adds `workspace_id` to all 28 tenant tables (backfilled then switched to `nullif(current_setting('app.workspace_id', true), '')::uuid`), nullable `styles.workspace_id`, and `quota_ledger.workspace_id`; updates per-workspace unique keys (keeping `accounts (platform, external_id)` global); converts all tenant-to-tenant FKs to composite `(workspace_id, ...)` via a rerunnable `DO` block reading `pg_constraint`; adds `check_style_visible()` invoker trigger; recreates `delivery_holds` and `research_daily` `WITH (security_invoker = true)`; enables and forces RLS with policies; creates `studio_app` (`NOLOGIN`, no `BYPASSRLS`, owns nothing) and grants table, view, and sequence privileges. Cites the four required PostgreSQL documentation URLs in comments.
- `packages/db/src/client.ts` — Added `LOCAL_WORKSPACE_ID`, `LOCAL_OWNER_USER_ID`, `runAsOwner` (internal, not re-exported from `@studio/db`), `forWorkspace(db, workspaceId, userId?)` with transaction-local `set_config(..., true)` (deferring past a leading `SET TRANSACTION ...`), `SET ROLE studio_app` per pooled Postgres client and once on PGlite, and `openDb({ surface })` (default `desktop` binds to local workspace; `hosted` returns unbound handle). Fixed `probeAppRole` parameter typing so both `pg.PoolClient` and `PGlite` typecheck cleanly.
- `packages/db/src/workspaces.ts` — New module exporting `SERVICE_TABLES`, `Workspace`/`Membership` types, `createWorkspace`, `getWorkspace`, `addMembership`, `listMemberships`, and re-exporting `LOCAL_WORKSPACE_ID`, `LOCAL_OWNER_USER_ID`, and `forWorkspace`.
- `packages/db/src/flags.ts` — Updated `setPublishingPaused` conflict target to `(workspace_id, key)`; added `servicePublishingPaused` (fails closed on missing/malformed) and `setServicePublishingPaused`; moved `publisherHeartbeat` writes to `service_flags`.
- `packages/db/src/alerts.ts` — Updated `raiseAlert` `ON CONFLICT` target to `(workspace_id, dedupe_key) WHERE acknowledged_at IS NULL`.
- `packages/db/src/brand-admin.ts` — Updated `addBrand` `ON CONFLICT` target to `(workspace_id, slug)`.
- `packages/db/src/dashboard.ts` — Updated `readSignals` and `readLiveStamp` to read `publisher_heartbeat:<mode>` from `service_flags`.
- `packages/db/src/migrate.ts` — Runs migrations via `runAsOwner` so `migrate(openDb(...))` succeeds after `studio_app` is created.
- `packages/db/src/seed.ts` — Split `seedBuiltinStyles` (runs as owner with `workspace_id = NULL`) and `seedDemoBrand` (bound workspace); added `stylesHasWorkspaceId` check so pre-`0023` migration tests (such as `packages/workflows/test/publishing-migration.test.ts`) continue to pass unchanged.
- `packages/db/src/testing.ts` — Fixed `createTestDb()` to bind `forWorkspace(db, LOCAL_WORKSPACE_ID, LOCAL_OWNER_USER_ID)` before `seedDemo`; added `createTwoWorkspaces()` running `a.db`, `b.db`, and `unbound` strictly as `studio_app`.
- `packages/db/src/index.ts` — Re-exports `./workspaces`.
- `packages/db/test/tenancy.test.ts` — Catalog coverage test (plus negative proof adding a bare table), generated per-table isolation test across all 28 tenant tables (read/update/delete/insert-as-A/cross-workspace FK/unbound), hybrid `styles`/`quota_ledger`, `workspaces`/`memberships` RLS, `security_invoker` views, per-workspace unique keys vs global `accounts (platform, external_id)`, `service_flags` and `openDb` surface checks, and pre-to-post migration count + SHA-256 digest preservation test. Fixed the `sharedInA` membership assertion to expect all 3 visible rows (both rows in A plus `shared-user`'s own row in B) and replaced raw `studio.state_writer` updates in the migration test with `createVideo`/`applyVideoEvent`/`createVideoAt` so `state-writer-only.test.ts` passes unchanged.
- `packages/agents/test/runner.test.ts` — Bound the raw `connectPostgres` pool in `raceConnections` to `LOCAL_WORKSPACE_ID`/`LOCAL_OWNER_USER_ID` (the only caller outside `packages/db` that opens a raw `connectPostgres` pool expecting local-workspace rows).

## Contract and schema changes

- New tables: `workspaces (id, name, created_at, deleted_at)`, `memberships (workspace_id, user_id, role, PRIMARY KEY (workspace_id, user_id))`, `service_flags (key PRIMARY KEY, value, updated_at)`.
- New role: `studio_app` (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`), granted `USAGE` on `public`, DML on tenant tables and `service_flags`/`research_windows`/`styles`, `SELECT` on `workspaces`/`memberships`/views, `SELECT, INSERT` on `quota_ledger`, `USAGE, SELECT` on all sequences, and no access to `schema_migrations`.
- Views recreated `WITH (security_invoker = true)`: `delivery_holds`, `research_daily`.
- Changed unique/primary keys (per workspace): `brands (workspace_id, slug)`, `alerts_open_dedupe ON alerts (workspace_id, dedupe_key) WHERE acknowledged_at IS NULL`, `topic_locks PRIMARY KEY (workspace_id, topic_key)`, `media_owners PRIMARY KEY (workspace_id, digest)` (and composite FK from `publications`), `publications (workspace_id, idempotency_key)`, `system_flags PRIMARY KEY (workspace_id, key)`. `styles` uses partial unique indexes `styles_builtin_slug (slug) WHERE workspace_id IS NULL` and `styles_workspace_slug (workspace_id, slug) WHERE workspace_id IS NOT NULL`. `accounts (platform, external_id)` stays global.
- Composite tenant FKs: generated across all tenant-to-tenant foreign keys with matching `UNIQUE (workspace_id, <ref_cols>)` constraints on parents; `check_style_visible()` guards `brand_styles.style_id` and `videos.style_id` because `styles.workspace_id` is nullable.
- New env/config/types: `STUDIO_SURFACE` (`desktop` default | `hosted`), `WorkspaceId`, `UserId`, `Role`.
- New exports in `@studio/db`: `LOCAL_WORKSPACE_ID`, `LOCAL_OWNER_USER_ID`, `forWorkspace`, `SERVICE_TABLES`, `createWorkspace`, `getWorkspace`, `addMembership`, `listMemberships`, `servicePublishingPaused`, `setServicePublishingPaused`, `seedBuiltinStyles`, `seedDemoBrand`, and `createTwoWorkspaces` (from `@studio/db/testing`).

## Table split (35 tables total)

- **Tenant tables (28):** `accounts`, `agent_runs`, `alerts`, `artifacts`, `brand_styles`, `brands`, `candidates`, `daily_videos`, `learning_experiments`, `lessons`, `media_owners`, `metrics`, `performance_runs`, `publications`, `publishing_waits`, `research_runs`, `review_assessments`, `reviews`, `scout_breakers`, `scout_polls`, `scout_reads`, `system_flags`, `topic_locks`, `variant_tests`, `video_events`, `video_progress`, `videos`, `view_history`.
- **Service and hybrid tables (7, `SERVICE_TABLES`):** `schema_migrations` (owner-only), `workspaces` (RLS `SELECT` via membership for `app.user_id`), `memberships` (RLS `SELECT` for `user_id = app.user_id` or bound `workspace_id`), `service_flags` (global kill switch and worker heartbeats), `research_windows` (global research rate windows), `styles` (hybrid: nullable `workspace_id`, `NULL` built-in readable by all and writable by none), `quota_ledger` (hybrid: `workspace_id NOT NULL`, `youtube_project` readable service-wide, writes require bound workspace).

## Queries changed due to unique keys or moved flags

- `packages/db/src/alerts.ts`: `ON CONFLICT (dedupe_key) ...` -> `ON CONFLICT (workspace_id, dedupe_key) WHERE acknowledged_at IS NULL DO NOTHING`.
- `packages/db/src/brand-admin.ts`: `ON CONFLICT (slug) ...` -> `ON CONFLICT (workspace_id, slug) DO NOTHING`.
- `packages/db/src/flags.ts`: `setPublishingPaused` `ON CONFLICT (key)` -> `ON CONFLICT (workspace_id, key)`; `publisherHeartbeat` moved from `system_flags` to `service_flags`.
- `packages/db/src/dashboard.ts`: `readSignals` and `readLiveStamp` read `publisher_heartbeat:<mode>` from `service_flags` instead of `system_flags`.
- `packages/db/src/seed.ts`: `seedBuiltinStyles` inserts `workspace_id = NULL` (omitting it only when `styles.workspace_id` does not exist yet on pre-`0023` schemas).

## Today query (`readBoard`) timing on compose Postgres 17.12

Measured on throwaway databases on `postgres://studio:studio@localhost:5432/studio` (`17.12 (Debian 17.12-1.pgdg13+1)`), 15 warm-up calls then `n = 100` calls per case, 117 board cards returned (200 videos, 344 publications, 176 metrics per workspace; `ANALYZE` run before each phase), via scratch script outside the repo:

| Case | min (ms) | median (ms) | mean (ms) | p95 (ms) | max (ms) | `posts` EXPLAIN exec (ms) | `posts` EXPLAIN plan (ms) | shared hit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Before mu1 (owner, 1 ws, 200 videos) | 4.44 | 5.36 | 5.42 | 5.99 | 7.77 | 1.418 | 0.104 | 546 |
| After mu1 (`studio_app` + `forWorkspace`, 1 ws, 200 videos) | 7.32 | 7.98 | 8.16 | 10.38 | 11.46 | 1.093 | 0.138 | 546 |
| After mu1 (`studio_app` + `forWorkspace`, 2 ws, 400 videos) | 4.95 | 6.55 | 6.84 | 10.60 | 17.85 | 0.424 | 0.152 | 377 |

**Explanation and limits:**
- End-to-end `readBoard` rose **+2.62 ms median** (5.36 -> 7.98 ms, ~1.49x) on the same 200-video dataset even though the main `posts` SQL execution stayed ~1.1–1.4 ms. `readBoard` issues 3 separate `db.query` calls, and `forWorkspace.query` wraps each one in `BEGIN` + `SELECT set_config('app.workspace_id', $1, true), set_config('app.user_id', $2, true)` + `<query>` + `COMMIT`, adding 9 extra round trips per `readBoard` call. Batching multi-query reads inside one `db.transaction` would pay that once.
- Limits: small in-memory dataset (all `shared hit`, no disk I/O), `EXPLAIN (ANALYZE, BUFFERS)` covered only the first (`posts`) query inside `readBoard`, and most seeded `metrics` rows had `captured_at` in the future (`actual rows=0` in `SubPlan 2`). At 2 workspaces the planner still Seq Scanned `publications` (`Rows Removed by Filter: 344`) while switching `metrics` to `Index Scan using metrics_publication_captured` with an RLS filter; multi-tenant scale will benefit from leading `workspace_id` composite indexes (e.g. `(workspace_id, mode, status, slot_at)` on `publications`). Host load from sibling workers caused scheduling jitter (explaining why `2ws` had a lower median than `1ws`).

## Commands run and verification results

- `pnpm typecheck` (before fix): failed with 2 TS2345 errors in `packages/db/src/client.ts:261,298` (`probeAppRole` parameter typed as `Pick<pg.PoolClient, "query">`). Fixed to `{ query(sql: string): Promise<{ rows: unknown[] }> }`.
- `pnpm --filter @studio/db typecheck`: exited 0.
- `pnpm --filter @studio/core exec vitest run test/config-log.test.ts`: `1 passed (1)`, `32 passed (32)`.
- `pnpm vitest run packages/core/test/env-example.test.ts packages/db/test/state-writer-only.test.ts packages/workflows/test/publishing-migration.test.ts packages/db/test/tenancy.test.ts` (after fixing `createTestDb`, `.env.example`, `seed.ts`, and `tenancy.test.ts`): `4 passed (4)`, `9 passed (9)` in `7.77s`.
- `pnpm test:pg` (compose Postgres 17.12, before `runner.test.ts` fix): `130 passed | 4 failed (134)` files, `2458 passed | 7 failed | 3 expected fail (2468)` tests in `781.77s` — `tenancy.test.ts`, `review.test.ts`, `robustness-render.test.ts`, `robustness-secrets.test.ts`, `production/activities.test.ts`, and the two loopback `ECONNREFUSED` tests in `run-day.test.ts` all passed on Postgres.
  - Fixed the 1 non-timeout failure: `packages/agents/test/runner.test.ts` (`raceConnections` opened an unbound `connectPostgres` pool). Re-ran `packages/agents/test/runner.test.ts` on Postgres: `1 passed (1)`, `20 passed (20)` in `11.41s`.
  - Remaining 3 timed-out files under heavy host contention (load avg ~51): `apps/cli/src/commands/publishing.test.ts` (2 × 30s), `apps/cli/src/commands/run-day.test.ts` (1 × 30s), `packages/workflows/src/demo/world.test.ts` (600s and 180s).
- `pnpm check` (sandboxed, full run at load avg 34–55):
  - `eslint .`: passed (exit 0).
  - `pnpm typecheck`: passed across all 10 packages (exit 0).
  - `vitest run`: `127 passed | 7 failed (134)` files, `2455 passed | 10 failed | 3 expected fail (2468)` tests in `720.91s`.
  - 3 sandbox `EPERM` failures (all passed outside sandbox in `pnpm test:pg`): `apps/cli/src/commands/run-day.test.ts` (2 tests) and `packages/workflows/src/review/review.test.ts` (1 test).
  - 7 timeout failures under load; re-ran alone after load eased (`34.11`):
    - `pnpm exec vitest run packages/workflows/src/production/activities.test.ts packages/workflows/test/robustness-secrets.test.ts`: `2 passed (2)`, `4 passed (4)` in `11.01s`.
    - `pnpm exec vitest run apps/cli/src/commands/publishing.test.ts packages/workflows/test/robustness-render.test.ts`: `2 passed (2)`, `8 passed (8)` in `38.36s`.
    - `pnpm exec vitest run apps/cli/src/commands/run-day.test.ts -t "takes the whole demo slate"`: `1 passed | 5 skipped (6)` in `3.60s`.

## Left undone or unverified

- `packages/workflows/src/demo/world.test.ts` (`runs a complete offline world` 600s timeout; `preserves the operator's earlier research` 180s timeout on Postgres and passed in `pnpm check` on PGlite) was not re-run to completion under calm load on either driver. Running `operator-world` alone on Postgres at load ~51 confirmed it was actively running queries (`SELECT content, meta FROM artifacts ...`, `INSERT INTO videos ...`), not deadlocked, before hitting its 180s timeout.
- `pnpm test:pg` was not re-run as a whole after the 1-line `packages/agents/test/runner.test.ts` fix (only `runner.test.ts` itself was re-run on Postgres, passing 20/20).
- `git status` / `git diff` could not run inside the sandbox (`fatal: gitfile does not point to a valid repository`).
- Callers outside `packages/db` (`apps/dashboard/src/runtime.ts`, `packages/workflows/src/runtime.ts`) were intentionally not modified to pass `surface: config.surface`; they continue using the `desktop` default (left for `mu2`/`mu3`/`mu11`).
- `pnpm test:render`, `pnpm test:temporal`, and `pnpm test:stack` were not run (outside `mu1` scope / not requested by the brief).
- Pre-existing `pg` deprecation warning surfaced during Postgres runs (`Calling client.query() when the client is already executing a query is deprecated and will be removed in pg@9.0`), likely from concurrent queries sharing a transaction client (e.g. `packages/workflows/src/demo/brands.ts:99`).
