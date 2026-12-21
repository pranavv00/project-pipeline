# vf1-publish-secrets-learning

Fixed verification findings **4, 7, 8, 13, 14, 15** and the minor publish-mode observation on `approved()` / `hasReviewOfCurrentPackage()`. All 10 assigned `it.fails` tests in `*.verify4.test.ts` were changed to `it` and pass. Changes are left uncommitted in the working tree.

## Files changed

- [live.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/publisher/src/live.ts) — **#4**: Bounded the YouTube resumable upload PUT loop with `maxRequests = Math.min(256, Math.max(32, Math.ceil(body.size / (16 * 1024 * 1024))))` (counting both upload and status-probe PUTs before each `authorized` call, avoiding an extra `youtube.find()` when the cap/deadline trips) and a file-size-scaled deadline (`+c.clock.now() + 10 * MINUTE + Math.ceil(body.size / (256 * 1024)) * 1000`), clamping `Retry-After` against the remaining deadline; stalls (`stalls > 2`), cap hits, and deadline hits throw `Fault("unknown")` so `service.ts` reconciles and holds as retryable `unknown` lookup.
- [contracts.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/publisher/src/contracts.ts) — **minor**: Passed `{ mode }` into `hasReviewOfCurrentPackage(db, id, { mode })` inside `approved()`.
- [service.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/publisher/src/service.ts) — **minor**: Passed `c.mode` into `approved(c.db, p.video_id, c.mode)`.
- [scheduler.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/publisher/src/scheduler.ts) — **minor / #7**: Passed `c.mode` into both `approved()` calls, and added `AND publications.private_id IS NULL` to the `ON CONFLICT (video_id, platform) DO UPDATE ... WHERE publications.status = 'cancelled'` guard so an existing `private_id` can never be wiped on rebooking.
- [operator.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/workflows/src/publishing/operator.ts) — **#7 / minor**: Added `AND private_id IS NULL` when `to !== "scheduled"` so rework does not cancel held YouTube publications that already have a `private_id`; added optional `mode: PublishMode = publishingMode()` to `operatorActions()` and `decideVideo()` and passed `mode` to `hasReviewOfCurrentPackage()` (including in `canReleasePublication()`, which already took `mode`) and to `saveReview()`.
- [log.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/core/src/log.ts) — **#8**: Added Telegram bot token regex `/(?:\bbot)?\d{6,}:[A-Za-z0-9_-]{30,}/g`, added `^(?:ct0|li_at)$` to `SECRET_FIELD` (`auth_token` already matches `token`), and excluded `;` from `PARAM` values so `Cookie:` headers redact values cleanly while keeping delimiters.
- [alerts.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/db/src/alerts.ts) — **#8**: Redacted `alert.message` (`String(redact(alert.message))`) and `alert.payload` (`redact(alert.payload ?? {})`) inside `raiseAlert()` before inserting.
- [experiments.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/workflows/src/learning/experiments.ts) — **#13a**: Stopped `finishExperiment()` from deadlocking permanently on late or missing-metric 7d readings: once every assigned video is `measured` with a settled 7d row for `plan.platform`, if any reading is not on-time (`!onCheckpoint(r)`) or lacks `plan.metric` (or `< 10` on-time), it closes the experiment with `winner: null`, `inconclusive: "incomplete_checkpoint"`, `excludedVideos`, and per-arm on-time `n`/`median` (without mixing late counters into on-time medians). Still returns `null` while any assigned video has no settled 7d row.
- [activities.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/workflows/src/learning/activities.ts) — **#13b**: Prefixed `performance_runs.batch` with `"fixture:"` when `rt.agents.mode === "fixture"` so empty fixture runs (no recording) replay without re-running offline agents yet never block a later `live` analysis of the same cohort.
- [report.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/workflows/src/learning/report.ts) — **#13c / #13a**: Filtered `mature` 7d observations in `weeklyReport()` by `r.captured <= now && dayOf(r.captured) <= start` (preventing readings captured after `clock.now()` in the same week from leaking into `slotAdvice`), and formatted `inconclusive` experiment results cleanly instead of `"Tied"`.
- [index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/agents/src/scout/collectors/index.ts) — **#14**: Added `validateTarget(kind, target)` covering all four collector kinds (`video`, `linkedin`, `instagram`, `x`) before quota checks, breaker checks, or `dispatch()`. LinkedIn enforces `/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,99}$/`, Instagram enforces username (no dots-only) or `#hashtag`, X enforces `/^@\d{1,25}$/` for `@` ids and trimmed non-empty <= 500 chars with no control chars for queries.
- [operating.md](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/docs/guide/operating.md) — **#15**: Listed stale topic (`stale_topic`) among the decision holds that exit `0` in `run-day` and noted "or reject" in the hold table, matching `apps/cli/src/commands/run-day.ts` (unchanged) and `PROGRESS.md`.
- Tests updated/added:
  - [resumable-and-binding.verify4.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/publisher/test/resumable-and-binding.verify4.test.ts) — unpinned #4, also asserts `"held"` and `status_reason === "unknown"`.
  - [live.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/publisher/test/live.test.ts) — added test covering 3 consecutive stalled 308s and file-sized deadline expiry.
  - [alerts-and-experiments.verify4.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/db/test/alerts-and-experiments.verify4.test.ts) — unpinned #8 (`raiseAlert`).
  - [footage-and-redaction.verify4.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/core/test/footage-and-redaction.verify4.test.ts) — unpinned #8 (both redaction tests only; footage/spelling tests untouched).
  - [config-log.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/core/test/config-log.test.ts) — added standalone redaction cases for Telegram URL/bare token, `ct0`, `li_at`, `auth_token` cookies, and `ct0`/`li_at` JSON fields.
  - [collectors-audit.verify4.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/agents/test/collectors-audit.verify4.test.ts) — unpinned #14.
  - [collectors.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/agents/test/collectors.test.ts) — added invalid target tests for `linkedin` and `x`.
  - [footage-and-review-audit.verify4.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/packages/workflows/test/footage-and-review-audit.verify4.test.ts) — unpinned #7 and #13a/b/c only; tightened #7 to assert `status === "held"`, `status_reason === "unpublished"`, `private_id === "yt-priv-123"`, and #13a to assert `finished?.winner === null`.
  - [edit-and-run-day.verify4.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/vf1-publish-secrets-learning/apps/cli/test/edit-and-run-day.verify4.test.ts) — unpinned #15 (`stale_topic` test only), updated expectation to `exit 0` and asserted `holdReason === "stale_topic"`.

## What happens on Finding 7 and Finding 15

- **#7 (`private_id` during rework):** Releasing a video to rework (e.g. `approved`) moves the video to `approved` and cancels only held publications where `platform_post_id IS NULL AND private_id IS NULL`. A held YouTube publication with a `private_id` stays `status = 'held'` with its `status_reason` (e.g. `'unpublished'`), `private_id`, and original `package_id`/`render_id`/`media_digest` intact. When the reworked video is later scheduled, `scheduler.ts` skips that row (`existing.status !== 'cancelled'`) and also guards `ON CONFLICT DO UPDATE` with `AND publications.private_id IS NULL`, while `service.ts:gate()` refuses to publish a different package against it — so the existing private upload is neither orphaned nor made public under the wrong package without operator action. Releasing to `scheduled` (not rework) still requeues it with `private_id` intact so dispatch checks visibility instead of re-uploading.
- **#15 (`stale_topic`):** `stale_topic` is a freshness-gate decision (reassess and release, or reject), not a broken step — matching `PROGRESS.md` and `apps/cli/src/commands/run-day.ts` (`BROKEN` intentionally omits `stale_topic`). Kept exit `0` and aligned `docs/guide/operating.md` and the test.

## Contract and schema changes

- **No SQL migrations or DB schema changes.**
- `operatorActions(db, id, mode = publishingMode())` and `decideVideo(db, id, decision, at, mode = publishingMode())` accept an optional trailing `mode: PublishMode` parameter (backwards-compatible with all existing callers).
- `finishExperiment()` may now include `inconclusive: "incomplete_checkpoint"` and `excludedVideos: VideoId[]` on the stored `result` JSON, with `winner: null` and nullable `arms[i].median` when a settled 7d reading is late or missing the target metric.
- `performance_runs.batch` values written while `rt.agents.mode === "fixture"` are prefixed with `"fixture:"`.

## Verification commands and output

- Targeted suites (8 files — `core`, `db`, `agents`, `publisher`, `learning`):
  - `pnpm exec vitest run --reporter=verbose packages/core/test/config-log.test.ts packages/core/test/footage-and-redaction.verify4.test.ts packages/db/test/alerts-and-experiments.verify4.test.ts packages/agents/test/collectors-audit.verify4.test.ts packages/agents/test/collectors.test.ts packages/publisher/test/resumable-and-binding.verify4.test.ts packages/publisher/test/live.test.ts packages/workflows/src/learning/learning.test.ts`
  - Result: `Test Files  8 passed (8)`, `Tests  84 passed | 6 expected fail (90)` (43.77s). The 6 expected failures are the untouched footage/spelling tests in `footage-and-redaction.verify4.test.ts`.
- `pnpm exec vitest run --reporter=verbose -t "stale_topic" apps/cli/test/edit-and-run-day.verify4.test.ts`
  - Result: `Test Files  1 passed (1)`, `Tests  1 passed | 2 skipped (3)` (8.95s).
- `pnpm exec vitest run --reporter=verbose -t "finishExperiment|empty fixture|weeklyReport slotAdvice|private_id" packages/workflows/test/footage-and-review-audit.verify4.test.ts`
  - Result: `Test Files  1 passed (1)`, `Tests  4 passed | 8 skipped (12)` (11.36s).
- `pnpm check`:
  - `eslint .`: passed (exit 0).
  - `pnpm -r --no-bail typecheck`: passed across all 10 packages (`core`, `db`, `storage`, `agents`, `media`, `publisher`, `render`, `workflows`, `cli`, `dashboard`).
  - `vitest run`: `Test Files  2 failed | 140 passed (142)`, `Tests  3 failed | 2485 passed | 23 expected fail (2511)`, duration `402.78s` (exit 1).
  - All 3 failures are the pre-existing sandbox loopback block (`connect EPERM 127.0.0.1:1 - Local (0.0.0.0:0)` instead of `ECONNREFUSED`), matching `docs/reports/verify-m4.md` §1:
    - `apps/cli/src/commands/run-day.test.ts:188` — `warns once about mixed storage and refuses a closed port before approving anything`
    - `apps/cli/src/commands/run-day.test.ts:251` — `checks Postgres at startup without exposing the connection credentials`
    - `packages/workflows/src/review/review.test.ts:369` — `holds with the store address and cause when packaging exhausts thumbnail upload retries`
  - Expected failures dropped from 33 (3 older + 30 verify4) to 23 (all 10 assigned verify4 tests now pass).
- `pnpm test:temporal`:
  - Exited 1 in sandbox: `Test Files  5 failed (5)`, `Tests  6 failed | 11 skipped (17)` (2.08s).
  - Printed: `Error: Failed to start ephemeral server: failed to start ephemeral server: Operation not permitted (os error 1): Operation not permitted (os error 1)`.

## Left undone or unverified

- `pnpm test:temporal` could not run inside this sandbox (ephemeral Temporal server blocked with `os error 1`); the lead should run it outside the sandbox.
- The 3 loopback `ECONNREFUSED` tests in `run-day.test.ts` and `review.test.ts` returned `EPERM 127.0.0.1:1` in this sandbox; not modified.
- `pnpm test:pg` and `pnpm test:stack` (real Postgres/MinIO) were not run (no network/loopback in sandbox).
- Live external APIs (YouTube Data API resumable upload, Telegram bot API, Python collectors) were not exercised against live services.
- `git diff` / `git commit` were not run (changes left uncommitted per instructions).
- Note: `packages/publisher/src/live.ts` uses `c.clock.now()` for the upload deadline; `SystemClock` advances with wall time in production, while tests advance `ManualClock` explicitly.
