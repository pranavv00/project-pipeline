Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: Studio is offered to many creators, on a desktop app and a hosted web app that share one core. Every other multi-user unit builds on this one: put every creator's row in a workspace and make the database itself refuse to show or change one workspace's rows to another, while today's single-operator data moves into a first workspace with nothing lost and every existing command keeps working.

## Read

`docs/design/multi-user.md`, decision 1 in full (it has the policy expression, the measured PGlite behaviour and the reasons). Then every file in `packages/db/migrations/`, `packages/db/src/client.ts`, `migrate.ts`, `testing.ts`, `seed.ts`, `flags.ts`. Check these pages before writing SQL and cite them in comments: https://www.postgresql.org/docs/current/ddl-rowsecurity.html, https://www.postgresql.org/docs/current/sql-createpolicy.html, https://www.postgresql.org/docs/current/sql-set.html, https://www.postgresql.org/docs/current/sql-createview.html.

## Yours

A new migration `packages/db/migrations/00NN_mu1_workspaces.sql` (next free number; the lead renumbers at merge). `packages/db/src/client.ts` (the binding), a new `packages/db/src/workspaces.ts`, `packages/db/src/testing.ts` (additions), `packages/db/src/flags.ts`, the branded id file in `packages/core/src/` (add `WorkspaceId`, `UserId`, `Role`), `packages/core/src/config.ts` (add only `STUDIO_SURFACE`, `desktop` or `hosted`, default `desktop`), and their tests. Not yours: anything outside `packages/db`, the id types and that one config line, and no query function's SQL except where a unique key changed under it.

## Build

1. **Tables.** `workspaces (id, name, created_at, deleted_at)`, `memberships (workspace_id, user_id text, role in owner|editor|viewer, PRIMARY KEY (workspace_id, user_id))`, `service_flags (key PRIMARY KEY, value jsonb, updated_at)`. `user_id` is an opaque text id from the identity layer; the desktop owner is `local-owner`. No foreign key to an auth table yet (mu3 adds it).
2. **A workspace on every tenant table.** Add `workspace_id uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001'` to every table that holds a creator's data, which fills existing rows, then set the default to `nullif(current_setting('app.workspace_id', true), '')::uuid`. Create that first workspace and a `local-owner` owner membership in the same migration. `styles.workspace_id` is nullable: `NULL` means built-in, readable by all, writable by none.
3. **Row security.** On every tenant table: `ENABLE` and `FORCE ROW LEVEL SECURITY`, one policy using the expression above for `USING` and `WITH CHECK`. `memberships`: readable where `user_id` equals `app.user_id` or the workspace is the bound one. Create role `studio_app` (no login here, no `BYPASSRLS`, owns nothing) with the grants it needs, including sequences. Recreate `delivery_holds` and `research_daily` `WITH (security_invoker = true)`.
4. **No cross-workspace references.** `UNIQUE (workspace_id, id)` on each parent and every foreign key between tenant tables made composite. Do it with a generator you can rerun (a script that reads `pg_constraint` and emits the SQL, or a `DO` block), not by hand.
5. **Per-workspace unique keys**, as listed in decision 1: `brands.slug`, the open `alerts.dedupe_key`, `topic_locks.topic_key`, `media_owners.digest`, `publications.idempotency_key`, `system_flags.key`. Keep `accounts (platform, external_id)` global.
6. **The binding.** `forWorkspace(db, workspaceId, userId?)` returns a `Db` whose `query` and `transaction` set `app.workspace_id` (and `app.user_id`) with `set_config(..., true)` in the same transaction. After migrating, app connections run as `studio_app` (`SET ROLE` on each pooled connection and once on PGlite). `openDb` takes the configured `surface`; on `desktop` (the default, so nothing else changes today) it returns a handle bound to the first workspace. On `hosted` it returns an unbound handle that sees nothing. Measure one dashboard read (the Today query in `dashboard.ts`) on compose Postgres before and after, and report the number with what limits it.
7. **Service flags.** The worker heartbeat moves to `service_flags`. Add `servicePublishingPaused` (missing or malformed means paused) beside the per-workspace `publishingPaused`; mu8 wires it into the guard.

## Tests

- **The coverage test (the lever):** reads the catalog and fails unless every table is either on the explicit service list (decision 1) or has `workspace_id NOT NULL`, row security enabled and forced, the tenant policy, and only composite foreign keys to other tenant tables. A future migration that adds a bare table fails CI.
- **Isolation, generated per table:** `createTwoWorkspaces()` (new, exported for other units) seeds A and B with the demo world. For every tenant table, B's handle reads none of A's rows, cannot update or delete them (0 rows), cannot insert a row naming A, and cannot insert a row in B pointing at A's parent id. An unbound handle reads nothing and writes nothing.
- **Migration loses nothing:** fill every table on the pre-migration schema, migrate, compare counts and a digest of every row (minus `workspace_id`) before and after. All rows are in the first workspace.
- Both drivers: run the suite under PGlite and under `pnpm test:pg`.
- The existing suite passes unchanged on the desktop default.

## Report, in addition to the usual

The table list split into tenant and service, the before and after timing with its explanation, and any query you had to change because of a unique key.
