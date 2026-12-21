# r6-manual-refresh report

Continued the uncommitted refresh across `README.md`, `docs/ROBUSTNESS.md`, and the eight files under `docs/guide/`. Finished the leftover draft placeholders, fixed three doc defects caught during verification, ran `pnpm typecheck`, `pnpm studio --help`, and `pnpm check`, and verified all markdown links, migration tables/views, `it.fails` markers, `VAULT_PREVIOUS_KEYS`, and all 95 test references in `docs/ROBUSTNESS.md`.

No source code was changed and no commit was made.

## Commit and what ran

- **Commit recorded in the manual:** `88fda6d54299a7912d506a02be14c814dc5984ac` (preserved from the earlier run in this worktree). `git status --short` and `git diff --stat` both exited 128 in this sandbox (`fatal: gitfile does not point to a valid repository: /Users/apple/Developer/Next Startup/piepline-wt/r6-manual-refresh/.git`), so HEAD could not be re-queried here.
- **Run in this continuation:**
  - `pnpm typecheck` — exit 0 (12 s, all 10 packages).
  - `pnpm studio --help` — exit 0; matches `README.md` line for line.
  - `pnpm check` — exit 0 (`Test Files  111 passed (111)`, `Tests  1732 passed | 3 expected fail (1735)`, duration `112.89s`, `== ci passed`).
  - TCP probe to `127.0.0.1:5432` and `127.0.0.1:9000` — both returned `EPERM` inside the sandbox.
  - Automated checks: markdown link/anchor scan (0 issues after fixing `docs/guide/troubleshooting.md:181`), `docs/ROBUSTNESS.md` test-reference scan (95 checked, 0 missing), migration `CREATE TABLE`/`CREATE VIEW` check (found missing `delivery_holds` view), `it.fails` scan (3 total, matching `docs/ROBUSTNESS.md`), `VAULT_PREVIOUS_KEYS` check (present in `packages/publisher/src/settings.ts`, `packages/workflows/test/publishing.test.ts`, and `.env.example`), leftover draft-marker grep (none remaining).
- **Previously run in this worktree (before continuation, recorded verbatim in the guide pages):** `pnpm install`, `pnpm studio research`, `inbox`, `run-day`, `approve`, `produce`, `review`, `release`, `reject`, `schedule status|sync`, `kill-switch`, `autonomy`, `accounts`, `alerts [--send]`, `brand list|show|add|set`, `results [--slots on|off]`, `report [--week]`, `collectors status|test|install`, `review-demo`, `simulate --days 14 [--faults]`, `demo-world --no-render|--reset`, `pnpm db:migrate`, `pnpm worker`, `pnpm format`, `pnpm test:temporal` (5 files, 17 passed), `pnpm test:render` (7 files, 845 passed), `pnpm --filter @studio/dashboard dev|build|start|smoke`, and the overlapping `pnpm check`, `pnpm test:pg`, and `pnpm test:stack` runs.

## Known problems: removed, kept, and added

Removed from the earlier manual (summarized in `docs/guide/development.md#changes-from-the-earlier-manual`):

1. Packaging stopped all topics — demo recordings plus a script-based packaging fallback exist (`apps/cli/src/commands/run-day.test.ts`, `review-demo`).
2. Only one source — five synthetic pages exist in `packages/workflows/src/review/checks.ts` (the general live-reader gap remains as #1).
3. Chrome response lost — patched in `packages/render/remotion-renderer.patch`; concurrent render checks passed in the earlier `pnpm test:render` run (845 tests across 7 files). Text wrapping under load remains as #4.
4. Two silent writers — embedded database lock refuses a second process (`packages/db/test/embedded.test.ts` and CLI output in `docs/guide/troubleshooting.md#embedded-database-busy`).
5. Port instructions — package README and `docs/guide/dashboard.md` use `-p 3100`; `-- -p 3100` still fails and is documented under Troubleshooting.
6. Reports in tracked notes — dry-run reports write under `.studio/brain/demo/dry_run/reports/`.
7. No daily starter — `pnpm studio schedule status|sync` and `workflows/test/research.temporal.spec.ts` cover daily schedule reconciliation.
8. No brand command, seed overwrote edits — `pnpm studio brand` adds/edits brands, and seed insert uses conflict-do-nothing (verified in `docs/guide/brands.md`).
9. Stale `.env.example` and no alert sender — `.env.example` includes redirects, project, Reddit, Telegram, and `VAULT_PREVIOUS_KEYS`; `alerts --send` checks Telegram configuration and HTTP delivery is tested with stubs.
10. Stale milestone summary — `PROGRESS.md` reflects the four-topic milestone; gate rejects unsure overrides.

Kept or added (current 11 items in `README.md`):

1. **Citation coverage** (kept/narrowed from old #2): `packages/workflows/src/review/checks.ts` only has 5 synthetic pages; unknown URLs yield `reviewer_unsure`.
2. **Missing cause on storage failure** (added; brief item 7): `packages/workflows/src/production/orchestration.ts:56-59` appends `error.message`, which is empty on aggregate connection errors, leaving `Voicing the script failed after retries. ` with no cause, no failed agent runs in `--verbose`, and no alert.
3. **Subcommand help** (added; brief item 7): `apps/cli/src/main.ts:24` checks `help`/`--help`/`-h` only as `argv[0]`, so `pnpm studio produce --help` exits 1 with `Unknown option '--help'`.
4. **Text layout under load** (added): word splits reproduced during production (`EXPERIMENT / AL`, `TRANSCRIPTION / ?`) and earlier `pnpm check` (`PROPOSE / D`), distinct from the patched Chrome response race.
5. **Editor activity replay** (kept, `it.fails` in `packages/workflows/test/robustness-production.test.ts:129`).
6. **One-sided authorization loss** (kept, `it.fails` in `packages/workflows/test/robustness-gate.test.ts:251`).
7. **Devanagari digits** (kept, `it.fails` in `packages/agents/test/packaging.verify3.test.ts:67`).
8. **Instagram research grant** (kept): publishing consent does not include Facebook Business Discovery; logged-out reels collector is disabled.
9. **Browser selection** (added): production and thumbnail paths look in different cached shell directories; set `REMOTION_BROWSER_EXECUTABLE`.
10. **Checks under load** (added, updated in this continuation): earlier concurrent runs hit timeouts and one check hit `PROPOSE / D`; this continuation's `pnpm check` passed all 111 files (1,732 passed, 3 expected failures, 112.89 s). Next's dev watcher also reported `EMFILE`; `WATCHPACK_POLLING=true` served `/today`.
11. **Weekly counts and views disagree** (added): `weeklyReport` (`packages/workflows/src/learning/report.ts:134-135`) passes `rt.clock.now()` to `confirmedPosts`, while `observations` (`packages/db/src/metrics.ts:135-145`) has no `published_at <= $3` cutoff.

## Places the manual was wrong (and fixes finished in this continuation)

Already corrected in the worktree before continuation (verified against source):

- `README.md` scripts and CLI table updated to match all 14 `package.json` scripts and exact `pnpm studio --help` output (20 commands).
- `docs/guide/brands.md`, `dashboard.md`, `going-live.md`, `how-it-works.md`, `operating.md`, `troubleshooting.md`, `data.md`, `development.md`, and `docs/ROBUSTNESS.md` updated for `brand`, `alerts`, `schedule`, `results`, `collectors`, `demo-world`, the 5 library styles (plus 2 demo styles and 19 component IDs in `packages/core/src/components.ts`), dashboard sign-in/passphrase/6 screens, two-step YouTube publish and wider `youtube.force-ssl` scope, `VAULT_PREVIOUS_KEYS`, append-only live-mode reviews, title tests refused, `run-day` exit code logic (`apps/cli/src/commands/run-day.ts`), migrations `0001`–`0021`, and the three brief-item-7 behaviors (`results --brand demo` filters `published_at <= $3` in `packages/db/src/results.ts:47`, so simulated future confirmations are hidden until wall clock passes them).

Fixed in this continuation:

- `README.md`: removed leftover `@limitedsummary` and `@limited` markers; replaced the stale `1,731 passed, 1 failed` summary with the continuation `pnpm check` result (111 files passed, 1,732 passed, 3 expected failures, 112.89 s); updated Known problem #10 accordingly.
- `docs/guide/development.md`: replaced the inaccurate "limited Vitest to two workers" sentence and `@limited` marker with the passing continuation `pnpm check` output; replaced `Pending.` and `@restack` with an explicit note that quiet repeats of `pnpm test:pg` and `pnpm test:stack` were not run in this sandbox (`EPERM` on `127.0.0.1:5432` and `127.0.0.1:9000`); updated Verification limits.
- `docs/guide/data.md`: added the missing `delivery_holds` view (`packages/db/migrations/0013_delivery_and_evidence.sql:51`).
- `docs/guide/troubleshooting.md`: fixed broken markdown link `[reported layout failure] that(../briefs/r7-layout-under-load.md)` -> `[reported layout failure](../briefs/r7-layout-under-load.md) that`.
- `docs/guide/operating.md`: added missing blank line before the code fence after line 415.
- `docs/ROBUSTNESS.md`: updated Run evidence with the continuation `pnpm check` result and sandbox note for `test:pg`/`test:stack`.

Note on `docs/reports/q1-publisher-boundary.md`: that report mentioned removing `VAULT_PREVIOUS_KEYS`, but current code has `VAULT_PREVIOUS_KEYS` in `packages/publisher/src/settings.ts:53`, `.env.example:34`, and `packages/workflows/test/publishing.test.ts:343`, so `docs/guide/going-live.md` correctly documents it.

## Commands that failed

In this continuation:

- `git status --short` — exit 128 (`fatal: gitfile does not point to a valid repository: /Users/apple/Developer/Next Startup/piepline-wt/r6-manual-refresh/.git`).
- `git diff --stat` — exit 128 (same error).
- TCP probe to `127.0.0.1:5432` and `127.0.0.1:9000` — `EPERM` (sandbox blocks local TCP connections).

Recorded earlier in this worktree (details in `docs/guide/development.md#verification` and `docs/guide/troubleshooting.md`):

- Earlier `pnpm check` #1 — exit 1 (6 files / 10 tests failed under load).
- Earlier `pnpm check` #2 — exit 1 (`robustness-secrets.test.ts` failed on `PROPOSE / D` word split before the scan).
- Earlier `pnpm test:pg` — exit 1 (13 files / 26 timeouts under load, plus `pg` concurrent-query deprecation warning).
- Earlier `pnpm test:stack` — exit 1 (2 files / 3 timeouts under load, plus 2 `57P01` connection-terminated errors).
- `DATABASE_URL= pnpm studio run-day --brand demo --approve-held` against closed port `19099` — exit 1 (all 4 topics stopped at `Voicing the script failed after retries.`).
- `pnpm studio produce --help` — exit 1 (`Unknown option '--help'`).
- `pnpm --filter @studio/dashboard dev -- -p 3100` — exit 1 (`no such directory: .../apps/dashboard/-p`).
- `DATABASE_URL=postgres://localhost/studio pnpm --filter @studio/dashboard start -p 3110` — exit 1 (`Set DASHBOARD_PASSPHRASE because DATABASE_URL is set.`).
- `pnpm studio kill-switch on` while dashboard held embedded DB — exit 1 (lock refused).
- `PUBLISH_MODE=" live" pnpm studio kill-switch status` — exit 1 (zod `invalid_value`).
- `PUBLISH_MODE=live pnpm studio run-day --brand demo` — exit 1 (`run-day refuses PUBLISH_MODE=live`).
- `pnpm studio` (no args) — exit 1 (prints usage).
- `pnpm studio produce --brand demo` (no approved video) — exit 1 (`No matching approved video for demo`).
- `pnpm studio produce --brand demo --topic "Unrecorded example"` — exit 1 (no offline writer recording).
- `pnpm studio release <id> --platform youtube` (no eligible hold) — exit 1.
- `pnpm worker` with temporary Temporal stopped — exit 1 (`Connection refused`).
- Setup-only failures in the earlier run when a scratch copy shared `node_modules` during another install (lint exit 2, CLI `ERR_MODULE_NOT_FOUND` for `tsx`).

## Not run for this guide

- In this continuation: quiet repeats of `pnpm test:pg` and `pnpm test:stack` (blocked by sandbox `EPERM` to `127.0.0.1:5432` and `127.0.0.1:9000`); re-runs of `pnpm test:render`, `pnpm test:temporal`, `pnpm studio run-day`, `demo-world`, dashboard `dev`/`build`/`start`/`smoke`, and `collectors install` (kept from the earlier run on this worktree; not repeated here).
- Overall (also marked in `docs/guide/development.md#verification-limits`): `pnpm stack:down` and volume removal, live API calls, paid providers, Google/Meta OAuth consent and grants, real key rotation, Telegram delivery, live collector sessions, destructive resets of operator data, system package installs, Postgres backup/restore, dashboard `screens` and `budget`, `demo-world --render`, and git branch/PR commands.
