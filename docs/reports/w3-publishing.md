**M4 publishing is implemented and verified.** Both 14-day simulations finished with zero missed and zero doubled posts. All changes remain uncommitted in the working tree for the lead.

## Verification

| Check | Result |
|---|---|
| `pnpm check` | Passed lint, typechecking and 716 tests across 45 files |
| `pnpm test:temporal` | Passed 7 tests across 2 files |
| `git diff --check` | Passed |

### 14-day simulation results

| Run | Platform | Expected | Posted | Held | Missed | Doubled |
|---|---|---:|---:|---:|---:|---:|
| Clean | YouTube | 14 | 14 | 0 | 0 | 0 |
| Clean | Instagram | 14 | 14 | 0 | 0 | 0 |
| Faults | YouTube | 14 | 14 | 0 | 0 | 0 |
| Faults | Instagram | 14 | 10 | 4 | 0 | 0 |

The four Instagram holds account for an inconclusive upload timeout, an authentication failure and two arrivals while the account was paused.

## Files implemented

### `packages/workflows/src/publishing/`

| File | Work |
|---|---|
| `types.ts` | JSON-safe activity, publication result and timer contracts. |
| `orchestration.ts` | Deterministic scheduling, freshness checks, dispatch, confirmation, quota deferral and account health orchestration. |
| `activities.ts` | Publisher integration, heartbeat, publication snapshots and escalation through `applyVideoEvent`. |
| `local.ts` | In-process runner with injectable timers and bounded activity retries. |
| `publisher.ts` | Runtime binding for fake and live adapters, OAuth configuration and single-publication processing. |
| `operator.ts` | Validated operator decisions, review-bound sign-offs and safe release handling. |
| `simulation.ts` | Isolated manual-clock simulation with fault injection and independent post counts. |

### Temporal and runtime

| File | Work |
|---|---|
| `src/runtime.ts` | Added the publisher and connected live Instagram Business Discovery. Dry runs retain fixture discovery. |
| `src/index.ts` | Appended publishing exports. |
| `src/temporal/ids.ts` | Added per-video publishing IDs and schedule IDs. |
| `src/temporal/activities.ts` | Registered publishing activities, durable waits and dispatcher activities. |
| `src/temporal/publishing-client.ts` | Duplicate-safe workflow starts and idempotent schedule registration. |
| `src/temporal/publishing-dispatch.ts` | Picks up reviewed videos and wakes eligible deferred work. |
| `src/temporal/publishing-workflows.ts` | Publishing workflow, interruptible timers, health checks and dispatch workflow. |
| `src/temporal/workflows.ts` | Exported the publishing workflows. |
| `src/temporal/main.ts` | Registers schedules when the worker starts. |

### Operator CLI

All eight commands are registered in `apps/cli/src/commands/index.ts`.

| File | Command and output |
|---|---|
| `inbox.ts` | `pnpm studio inbox` lists holds, reasons, permitted decisions and outstanding publication issues. |
| `approve.ts` | `pnpm studio approve <video>` prints the video ID and resulting approved or reviewed state. |
| `reject.ts` | `pnpm studio reject <video> --reason "off brand"` records the reason and prints the failed state. |
| `release.ts` | `pnpm studio release <video> --to rendered` validates the destination and prints the resulting state. |
| `kill-switch.ts` | `pnpm studio kill-switch on\|off\|status` prints whether publishing is paused or enabled. |
| `accounts.ts` | `pnpm studio accounts` prints account status, mode, token age, remaining quota and last health check. |
| `autonomy.ts` | `pnpm studio autonomy --brand demo --mode approve_flagged` prints the updated brand and mode. |
| `simulate.ts` | `pnpm studio simulate --days 14 [--faults]` prints both platforms' delivery totals. |

### Tests

- `packages/workflows/test/publishing.test.ts` covers duplicate refusal, timeout reconciliation, abandoned claims, quota deferral, authentication isolation, kill-switch recovery, freshness, review binding, preflight, visibility rechecks, health and discovery routing.
- `packages/workflows/test/publishing.temporal.spec.ts` verifies duplicate triggers, durable pause recovery, interruptible waits and scheduled health checks against a local Temporal server.
- `apps/cli/src/commands/publishing.test.ts` exercises all eight commands, audited operator transitions, review restrictions and both simulations.

## Contracts and schema

- Added `Runtime.publisher` without changing existing runtime field types.
- Added the publishing activity and result contracts, injectable timer callback, local runner, operator decision helpers and Temporal client exports.
- Added `packages/db/migrations/0011_publishing.sql`. Its `publishing_waits` table records the video ID, publishing mode and whether the workflow awaits operator action or dispatch.
- Added a six-hour health schedule and a one-minute dispatcher schedule. The dispatcher allows reviewed arrivals and released holds to reach the same per-video workflow.
- Preserved the existing core state machine, publisher package and publication schema. Every video state transition continues through `applyVideoEvent`.

## Run it

```bash
pnpm check
pnpm test:temporal

pnpm studio simulate --days 14
pnpm studio simulate --days 14 --faults
```

For the persistent worker with the local stack configured:

```bash
pnpm stack:up
pnpm db:migrate
pnpm worker
```

The worker registers both schedules and consumes reviewed videos. Publishing defaults to `dry_run`.

## Remaining verification and integration notes

- No real Google or Meta credentials were used. Live uploads, live Business Discovery permissions and external media reachability remain unverified.
- Database tests used embedded Postgres. I did not run `pnpm test:pg` or the full Docker stack.
- The publisher exposes its queue-wide tick publicly. I used its existing per-key service implementation through relative source imports to keep each workflow responsible for its own video, within the assigned file boundaries. A public per-key publisher export would simplify that dependency later.
- Ambiguous upload outcomes remain held when channel lookup cannot establish acceptance. They are never blindly resubmitted.

No commit was created, and no real content was published.