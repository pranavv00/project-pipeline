Continued the existing uncommitted work and fixed the initial compilation errors. **Both 14-day simulations now deliver all 28 posts, including recovery of the four held Instagram posts.**

The real Temporal suite passes. The full repository checks remain red because three dashboard tests conflict with the strengthened rules.

## Changes

| Files | Changes |
|---|---|
| `packages/workflows/src/publishing/{activities,orchestration,types}.ts` | Recover eligible held destinations, reconcile unknown uploads after 15 minutes, and alert on exhausted retries. |
| `publishing/operator.ts` | Added per-platform release and shared eligibility checks. |
| `publishing/publisher.ts`, `.env.example` | Added both OAuth redirect variables and explicit missing-variable errors. |
| `publishing/simulation.ts` | Count missed deliveries and report recovered posts. |
| `temporal/{publishing-client,publishing-dispatch,publishing-workflows}.ts` | Restart failed executions, recover orphaned scheduled videos, and persist escalation through database outages. |
| `temporal/{workflows,pipeline-workflows}.ts` | Expose the existing hourly learning workflow through the worker entry point. |
| `pipeline/{activities,orchestration}.ts` | Report outstanding destination holds alongside the parent video state. |
| `packages/publisher/src/{digest,scheduler,service}.ts` | Hash media before reservation, verify it before dispatch, enforce brand ownership, and fence stale Instagram preparation attempts. |
| `publisher/src/{fake,simulation}.ts` | Model delayed platform visibility and account recovery. |
| `packages/db/src/{client,reviews,video-state}.ts` | Redact reviewer prose at write boundaries and enforce current review and render evidence during transitions. |
| `db/src/{publications,videos,dashboard}.ts` | Expose delivery ownership, preparation state and unresolved platform holds. |
| `apps/cli/src/commands/{inbox,release,simulate}.ts` | Show actionable destination holds and recovery totals. |
| Publishing, learning, database, CLI and robustness tests | Converted corrected expected failures and added regression coverage for recovery, media replacement, concurrent attempts and Temporal retries. |

### Schema and contracts

New migration [0013_delivery_and_evidence.sql](packages/db/migrations/0013_delivery_and_evidence.sql) introduces:

- One open experiment per brand **and mode**.
- Database validation of at least ten distinct, measured, brand-owned videos with seven-day evidence.
- Artifact invalidation on attempted in-place edits.
- Durable `media_owners`, publication `media_digest` and `preparing` fields.
- A `delivery_holds` view for reporting unresolved destinations.

The CLI now supports:

```bash
pnpm studio inbox
pnpm studio release <video-uuid> --platform instagram
pnpm studio release <video-uuid> --platform youtube
```

The per-video production Temporal binding was already present on `main`. I verified it and added a real-server regression test for simultaneous and completed starts.

## Verification

All suites ran sequentially with one Vitest worker.

| Command | Result |
|---|---|
| `pnpm typecheck` | Passed after repairing the partial edit |
| `pnpm check` | Lint and typecheck passed. 867 passed, 3 failed, 11 expected failures |
| `pnpm test:temporal` | **12 passed across 4 files** |
| `pnpm test:stack` | 873 passed, 3 failed, 11 expected failures |
| `git diff --check` | Passed |

The Temporal outage test verified three failed activity attempts, an operator alert, a replacement execution, and exactly one confirmed post per platform.

### Manual simulation output

```text
$ pnpm studio simulate --days 14
.env not found. Continuing without it.
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0

$ pnpm studio simulate --days 14 --faults
.env not found. Continuing without it.
instagram  recovered 4 held posts after account restoration
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0
```

### Remaining failures and scope boundaries

**Three dashboard tests fail identically on embedded Postgres and the real stack.** I left these files untouched as instructed.

- `apps/dashboard/test/dashboard.test.ts` inserts a lesson claiming ten videos with empty evidence.
- `apps/dashboard/test/dashboard.verify3.test.ts` contains two tests requiring approval of an unsure review. That conflicts with the fail-closed review requirement.

**Two pinned expected failures remain in the requested robustness files.**

1. `robustness-gate.test.ts` requires the parent video to become `needs_human` after one platform loses authorization. `publishing.verify3.test.ts` explicitly requires `published` for the same outcome. I preserved both assertions and followed the established partial-publication decision, exposing the unresolved hold through state detail, inbox and pipeline reporting.
2. The editor replay charge originates in [research/activities.ts:233](packages/workflows/src/research/activities.ts#L233), with the repeated agent invocation at [line 263](packages/workflows/src/research/activities.ts#L263). That source is outside my assigned directories. It needs a durable, serialized decision cache keyed by brand, day and exact input versions.

Live OAuth and real platform uploads were not exercised. All publishing verification remained in dry-run mode. No commits or pushes were made.