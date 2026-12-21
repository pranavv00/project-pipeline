# Thermo review: wt/q1-publisher-boundary @ 17cedc6

Scope: `git diff main...HEAD` in `/Users/apple/Developer/Next Startup/piepline-wt/q1-publisher-boundary`, 37 files.

Ran (all pass): `packages/publisher/test/{policy,boundary,live}.test.ts`, `packages/db/test/hold-reasons.test.ts`, `packages/workflows/test/{publishing,publishing.verify3,publishing-audit.verify3}.test.ts`, `apps/dashboard/test/oauth.test.ts`. 77 tests.

## Findings, most serious first

### 1. Medium-high: open publishing workflows stop replaying after deploy, and a peer post can be missed (read only)

`packages/workflows/src/publishing/orchestration.ts:14-18` and `:57` are workflow code. They now branch on fields that activity results recorded before the deploy do not have:
- `row.canResume`, a new field in `Destination` (`types.ts`). Old history payloads don't have it, so it reads as `undefined`.
- `after.slotReason === "quota"`. Old payloads carry the label `"quota or rate limit"`.

Main's decisions for the same recorded input:
- a held `unknown` row with `started >= updated + 15m` returned its deadline, so `advancePublication` ran at once;
- a held `paused` row with the switch off returned 0;
- a quota move added the platform to `deferred`.

On replay the new code returns `null` for the first two and never sets `deferred` for the third, so it issues a different command (a `publishingWait` activity or a timer instead of `advancePublication`). That is a nondeterminism error. The workflow task fails and retries forever.

Concrete path: an ambiguous YouTube upload is held `unknown`. The dispatcher starts the workflow once the lookup is due. The workflow runs the lookup, then sleeps until the Instagram slot. Deploy this branch, the worker restarts and replays, and the replay fails. The dispatcher's `startPublishing` uses `workflowIdConflictPolicy: "USE_EXISTING"` (`publishing-client.ts:25`), so it attaches to the stuck run. Nothing sends the Instagram post: that is a missed post. The repo has no `patched()`, no worker versioning and no replay test.

Fix, either of:
- Gate the new branches with `patched("hold-policy")`, or fall back to main's logic when `canResume === undefined` and accept both `"quota"` and `"quota or rate limit"`.
- Or drain or terminate the open `publishingWorkflow` runs before you deploy, and say so in the PR.

### 2. Low-medium: the migration makes legacy unexplained holds releasable by a whole-video release (read only)

`0021_hold_reasons.sql:20-22` rewrites `held` + `NULL` to `'state'`. The report says this keeps them blocked, and for `resumable()` that holds. But `decideVideo` (`packages/workflows/src/publishing/operator.ts:113-114`) requeues held rows with `status_reason NOT IN ('unknown','lookup_failed')`:
- Before: `NULL NOT IN (...)` is NULL, so legacy rows survived a whole-video release.
- After: `'state'` passes the filter, so a whole-video release sets those rows to `scheduled` (or `cancelled`), and the next tick can send them.

The send gate and the passing-review check still apply, so this does not bypass review. It does lift a hold that held before.

Only legacy or test rows can be `held` with no reason: every current writer sets a reason.

Fix, either of:
- Add a code that `decideVideo` excludes.
- Or exclude `'state'` rows that came from NULL there.

### 3. Low: `previousKeys` is still not supplied in production (read only)

The worker's report says it is "wired through the worker binding". In fact:
- `bindPublisher` gained a parameter, but `packages/workflows/src/runtime.ts:95` calls it without one.
- `discoveryReader` in `research/graph.ts:11` gets none.
- The dashboard's `createPublisher` gets none.
- `VAULT_PREVIOUS_KEYS` was removed.

So key rotation still cannot work outside tests. After you change `VAULT_KEY`, every decrypt raises `Fault("auth")`. This was already true on main, so it is not a regression, but it does not meet the brief ("wire it end to end ... or delete it").

There is no leak path:
- `key()` errors are a fixed string.
- Only the 24-hex SHA-256 prefix (`token_key_id`) reaches the database, as on main.
- Nothing puts keys in a Temporal payload.
- `seal()` always uses the active key. An empty list changes nothing, and a malformed entry fails construction closed.

### 4. Low: the dispatcher now depends on the vault (read only)

`temporal/publishing-dispatch.ts:55` reads `rt.publisher.project`. The `runtime.ts:140` getter builds the publisher, and in live mode that means the vault and the live adapters. If `VAULT_KEY` is bad or an OAuth redirect is missing, the first held candidate makes the whole dispatch activity throw. The rest of the list is then never started or signalled, including settled videos whose subscription should be closed.

On main the dispatcher never touched the vault. Read `GOOGLE_PROJECT_ID` from the runtime env instead.

### 5. Low: the project setting is now read in three places (read only)

- `operator.ts:128` uses `process.env.GOOGLE_PROJECT_ID || "default"`.
- The worker uses the runtime `env` (`publisher.ts:21`).
- The dispatcher uses `rt.publisher.project`.

They agree when every process passes `process.env`. They differ wherever `createRuntime({} , …)` is used (`run-day.ts:61`, demo, tests).

This is not an outcome change: the send gate (`service.ts:124`) already re-held a project mismatch as `account`. But the "check the project everywhere" rule now has three sources.

### 6. Info: further behaviour differences, none of which lets a held post go out

- The dispatcher's `NOT EXISTS other-mode publication` now applies to every `scheduled` candidate (main applied it only to unsubscribed fresh starts). Mixed-mode videos are refused by `scheduleVideo` anyway.
- Main started an unsubscribed `scheduled` video even when all its rows were held and could not resume. The new dispatcher does not. After a release the row becomes `scheduled` and is picked up, so nothing is stranded.
- `scheduleVideo`'s publisher-hold restore now also requires a matching project, a matching account mode and no `platform_post_id`. Main moved the video back to `scheduled` even when the service would then refuse the resume.
- Worker OAuth id and secret are now trimmed, and whitespace-only values count as unset. This matches the dashboard.
- Dashboard seed rows now show codes (`unknown`, `auth`) instead of sentences. The seed lives in a file outside the brief's scope.

## Answers to the eight checks

1. **Behaviour.** Before and after match for each path:
   - Service: lookup is 15 min, ignores the switch and the account; switch needs the switch off and no post id; reconnect needs an active account, no post id and now the same project.
   - Dispatcher SQL, old against new `shouldStart`, compared clause by clause.
   - `scheduleVideo` restore and orchestration `nextStep`.
   - Operator release: the same 11 reasons, the post-id rule, an active account in this mode, the switch off, the video state and a passing review.

   I found no path that releases a post that was held before, apart from finding 2. The only path that strands a post is finding 1.
2. **Migration.**
   - Every reason current code writes is already a code. I searched main's history for writers.
   - The only sentences are the two `seed-world` fixtures, plus `'quota or rate limit'`. All three are mapped.
   - An unmatched string becomes its own `slot_kind`, or is left as `status_reason`, and the `ADD CONSTRAINT` then fails. `migrate.ts` runs each file in a transaction, so the whole migration rolls back and is refused. Nothing is half-applied or silently rewritten.
   - The full-table `UPDATE` also fires the `publication_owner` AFTER trigger. That is fine while ownership holds.
   - No current write path can trip the new CHECKs. The trigger maps old labels, so an old-version worker during a rolling deploy is also safe. Held with NULL is rewritten, not refused (see finding 2).
3. **One construction site.**
   - Dry run cannot reach a live adapter. `live()` requires `c.mode === "live"`, and the wrapped `http` checks `process.env.PUBLISH_MODE` on every request. Every live request goes through it (all `authorized`/`request` calls take the wrapped `http`).
   - The removed sites held no check the single site lacks. Main's `bindPublisher` mismatch throw is replaced by the `live()` assert, which throws `Fault("paused")` at construction.
   - The discovery reader gives research only `{status, body, headers}`:
     - `access_token` keys are dropped and `next`/`previous` become "available".
     - Error bodies are reduced to `{error:{code}}`, and headers come from an allowlist.
     - Errors are fixed strings with no `cause`.

     This is stricter than main, which handed research the raw Graph body, including paging URLs that carry the token.
4. **Rotation.** See finding 3.
5. **Settings.** The dashboard's `oauthReadiness` gives the same `missing` list in the same order, and the worker gives the same redirect error. `validVaultKey` is the same function in both. `createPublisher` now calls `loadConfig(env)` on the whole env when no mode is passed, but those processes already parse the same env at startup.
6. **Topic key.** `topicLockKey` is byte-identical to both removed copies, so existing rows match and the collisions are unchanged.
7. **Allowlist.**
   - None of the 16 builds a vault directly: they import `simulation`, `scheduler.slots`, `contracts`, `variants` and `createPublisher` (a dry-run test).
   - The regex misses absolute paths and a bare directory import (`"../../publisher/src"`). A directory import reaches only the public index. `@studio/publisher/src/*` is blocked by the `exports` map.
   - The vault regex can be dodged by aliasing, but an alias still needs a deep import that the import check catches.
8. **Tests.** No test was deleted. The changes:
   - `slot_reason` was swapped for `slot_kind` in one assertion.
   - `topicKey` was renamed to `topic`, and one normalisation case was added.
   - Imports were moved to package exports.

   None of them asserts less than before.

## Verdict

Safe after these changes:
- Fix finding 1, or drain open publishing workflows before deploying.
- Fix finding 2, or accept it in writing.
- Correct the report's claim about `previousKeys`.

## Not done

- No replay test against a real Temporal history.
- No migration run against a populated database (only the synthetic table test and empty-DB migrations ran).
- Did not run `pnpm test:temporal` or the simulations.
