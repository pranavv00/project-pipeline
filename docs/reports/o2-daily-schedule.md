Implemented automatic daily production for active brands. **`pnpm worker` now syncs brand schedules on startup.** Operators no longer need to run `run-day` to start the day.

The default start time is **07:00 local time**, leaving time for production and review before evening posting slots. CLI and dashboard approvals are picked up by the existing minute-by-minute dispatcher. Held topics do not block the daily workflow.

### Changes

| Files | What changed |
|---|---|
| `packages/workflows/src/daily/` | Daily orchestration, production limits, approval pickup, failure holds and alerts. |
| `packages/workflows/src/temporal/` | Extended the existing brand-day workflow, connected per-video workflows, reconciled schedules and added startup sync. |
| `packages/core/src/brand.ts` | Added `dailyStartTime`, validated as `HH:mm`. |
| `packages/db/src/seed.ts` | Preserved demo scheduling settings across startup. |
| `packages/db/migrations/0017_daily.sql` | Added `daily_videos` to persist reservations and enforce the original day's production limit. |
| `apps/cli/src/commands/schedule.ts` and `index.ts` | Added and registered `schedule status` and `schedule sync`. |
| `daily/orchestration.test.ts` and `test/daily.temporal.spec.ts` | Added nine tests covering orchestration and Temporal behavior. |

### Commands verified

Against a local Temporal server with demo data, the commands printed:

```text
$ pnpm studio schedule status
demo  unscheduled  07:00 Asia/Kolkata  next —

$ pnpm studio schedule sync
demo  07:00 Asia/Kolkata  active  next 2026-12-21T01:30:00.000Z

$ pnpm studio schedule status
demo  07:00 Asia/Kolkata  active  next 2026-12-21T01:30:00.000Z
```

For normal operation, run `pnpm db:migrate` followed by `pnpm worker` with the shared Postgres and Temporal stack configured.

### Verification

- **`pnpm check` passed** on its single full run. All 76 test files passed, with 907 passing tests and 3 expected failures.
- **Five Temporal integration tests passed**, covering duplicate triggers, worker restart, paused brands, delayed approvals through scheduling, demo parity and failure escalation.
- **Four fake-activity tests passed.**

I used recorded fixtures and substitute media. I did not run the entire Temporal suite, real browser rendering, the shared Postgres stack or live publishing. Publishing remained in dry-run mode.

Changes are uncommitted in the working tree.