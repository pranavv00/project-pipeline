**All five findings confirmed and fixed.** `pnpm check` passed on its single run. Both simulations finished with zero missed and zero doubled posts. Changes are uncommitted.

## Findings

| Finding | Confirmation and fix |
|---|---|
| 1. Temporal replay | Confirmed by recording a history with `main` and reproducing `DeterminismViolationError` on the reviewed branch. Restored compatibility with missing `canResume` and the legacy quota label. The same history now replays successfully. |
| 2. Missing hold reason | Confirmed. Added the blocked `unexplained` reason and excluded it from whole-video release. A populated migration test verifies that it stays held while a genuine `state` hold is released. |
| 3. Key rotation | Confirmed. Wired `VAULT_PREVIOUS_KEYS` through the worker binding and publisher factory. A mocked token refresh proves the old key can read the original grant and the new key seals the refreshed token. |
| 4. Dispatcher vault dependency | Confirmed. Dispatch reads public settings without constructing the vault. Activity registration also remains lazy. A broken-key test passes. |
| 5. Project setting | Confirmed. Centralized project resolution and exposed the resolved project through the runtime binding. Operator release accepts the same injected project. |

## Files changed

| File | Change |
|---|---|
| `packages/workflows/src/publishing/orchestration.ts` | Legacy replay decisions and quota-label compatibility. |
| `packages/workflows/src/publishing/activities.ts` | Defer publisher access until an activity needs it. |
| `packages/workflows/src/publishing/operator.ts` | Preserve unexplained holds and use shared project resolution. |
| `packages/workflows/src/publishing/publisher.ts` | Bind rotation keys lazily and separate public settings from credentials. |
| `packages/workflows/src/runtime.ts` | Wire the lazy worker binding and expose its public settings. |
| `packages/workflows/src/temporal/publishing-dispatch.ts` | Read the project without accessing the publisher. |
| `packages/publisher/src/settings.ts` | Shared project resolver and previous-key parser. |
| `packages/publisher/src/index.ts` | Read previous keys from the environment when no explicit list is supplied. |
| `packages/publisher/src/policy.ts` | Classify `unexplained` as blocked. |
| `packages/db/migrations/0021_hold_reasons.sql` | Normalize missing held reasons to `unexplained` and permit that code. |
| `packages/db/src/publications.ts` | Extend `PublicationHold` with `unexplained`. |
| `.env.example` | Document comma-separated `VAULT_PREVIOUS_KEYS`. |
| `docs/reports/q1-publisher-boundary.md` | Correct the original rotation claim and legacy-hold description. |
| `packages/workflows/test/publishing-main.json` | Recorded open workflow history from `main` at `0248ca3`. |
| `packages/workflows/test/publishing-replay.test.ts` | Replay regression and legacy switch/quota decisions. |
| `packages/workflows/test/publishing-migration.test.ts` | Populated migration followed by whole-video release. |
| `packages/workflows/test/publishing.test.ts` | Rotation, broken-vault dispatch and shared-project tests. |
| `packages/publisher/test/policy.test.ts` | Blocked-reason coverage. |
| `packages/db/test/hold-reasons.test.ts` | Updated migration expectation. |

The replay test uses Temporal’s documented [Worker.runReplayHistory](https://typescript.temporal.io/api/classes/worker.Worker#runreplayhistory) API.

## Verification

**Touched test files**

```text
Test Files  5 passed (5)
     Tests  46 passed (46)
  Duration  3.12s
```

**`pnpm check`** — run once. Lint, typechecks and the environment-example consistency test passed.

```text
Test Files  102 passed (102)
     Tests  1693 passed | 3 expected fail (1696)
  Start at  16:59:15
  Duration  128.41s (tests 94%, import 5%)

== ci passed
```

**`pnpm test:temporal`**

```text
Test Files  5 passed (5)
     Tests  17 passed (17)
  Start at  16:58:25
  Duration  11.56s (tests 95%, import 4%, transform 1%)
```

The complete 584-line [Temporal output](file:///tmp/q1-boundary-temporal.log) and [full check output](file:///tmp/q1-boundary-check.log) are saved locally.

**`pnpm studio simulate --days 14`**

```text
$ node --env-file-if-exists=.env --import tsx apps/cli/src/main.ts simulate --days 14
.env not found. Continuing without it.
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0
```

**`pnpm studio simulate --days 14 --faults`**

```text
$ node --env-file-if-exists=.env --import tsx apps/cli/src/main.ts simulate --days 14 --faults
.env not found. Continuing without it.
instagram  recovered 4 held posts after account restoration
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0
```

`git diff --check` passed.

## Not checked

- Real YouTube or Instagram requests. Rotation used mocked OAuth responses.
- Migration against an external PostgreSQL server. The populated migration test used embedded PostgreSQL.
- Replay of production histories. The recorded history used `main`’s workflow with controlled activity results on a local Temporal server.
- A deployment or rolling worker upgrade.

No commit or push was made.