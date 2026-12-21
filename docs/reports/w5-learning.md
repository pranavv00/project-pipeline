**M6 is implemented and ready for the lead to merge.** I continued the existing uncommitted work. All 708 tests passed across 47 files, with lint and typechecking green. No commit was made.

## Files changed

| File | What it does |
|---|---|
| `packages/db/src/metrics.ts` | Collects checkpoint metrics once, calculates brand-specific median verdicts, and identifies videos ready for measurement. |
| `packages/db/src/lessons.ts` | Validates evidence against stored measurements, rejects contradictory claims, and stores accepted lessons idempotently. |
| `packages/db/migrations/0013_learning.sql` | Adds lesson isolation, experiment storage and analyst replay persistence. |
| `packages/db/test/metrics.test.ts` | Tests checkpoint uniqueness, median verdicts and mode isolation. |
| `packages/db/test/lessons.test.ts` | Tests nine versus ten videos, duplicate evidence, contradictory statements and replay safety. |
| `packages/agents/src/roles/analyze-performance.ts` | Implements the structured, tool-free `performance_analyst` role. |
| `packages/agents/test/analyze-performance.test.ts` | Tests schema retries and recording replay. |
| `packages/agents/fixtures/agents/performance_analyst/*.json` | Provides the offline analyst recording. |
| `packages/workflows/src/learning/types.ts` | Defines the activity, publisher stats and analysis contracts. |
| `packages/workflows/src/learning/orchestration.ts` | Provides deterministic orchestration with account-level fault isolation. |
| `packages/workflows/src/learning/activities.ts` | Binds collection, state transitions, analysis, retries and brain synchronization to the runtime. |
| `packages/workflows/src/learning/brain.ts` | Writes covered topics immediately after confirmed publication and reconciles accepted lessons without duplicates. |
| `packages/workflows/src/learning/experiments.ts` | Registers two-arm experiments and evaluates results after sufficient measured evidence. |
| `packages/workflows/src/learning/report.ts` | Generates weekly Markdown reports and evidence-backed posting-time advice. |
| `packages/workflows/src/learning/learning.test.ts` | Covers the 14-day simulation, measurement timing, experiments, brain recovery, budget recovery and publisher faults. |
| `apps/cli/src/commands/report.ts` | Implements `studio report`. |

Only appended registration and export lines to the four shared `index.ts` files.

## Contracts and schema

- **`lessons`** gains `mode`, `evidence_key`, a uniqueness constraint and a safeguard preventing simulated lessons from becoming active live guidance.
- **`learning_experiments`** stores variable, platform, metric, assigned videos and results. A partial unique index permits one open experiment per brand.
- **`performance_runs`** caches analyst outcomes by brand, mode and evidence batch.
- **Workflow exports** include `runLearning`, `learnBrand`, `createLearningActivities`, `startExperiment`, `finishExperiment`, `slotAdvice` and `weeklyReport`.
- **Publisher integration** uses the existing `mode` and `stats(accountId, postId)` interface.

The existing metrics schema, video-state machine and publisher contracts are unchanged. All state changes use `applyVideoEvent`.

## Run it

```bash
pnpm studio report --brand demo
pnpm studio report --brand demo --week 2026-W51
```

Both print Markdown and save it under the brand's brain folder.

- Live reports use `brain/demo/reports/2026-W51.md`.
- Simulated reports use `brain/demo/dry_run/reports/2026-W51.md`.

The isolated 14-day seeded CLI run produced 42 checkpoint readings and the following results.

| Result | Observed |
|---|---:|
| Second-week publications | 7 |
| Second-week views | 770 |
| Median views | 103 → 110 |
| Median likes | 17 → 10 |
| Slot recommendation | Keep configured slots |

The saved Markdown matched stdout byte for byte.

For the learning worker, call `await runLearning(rt, publisher, brandId)` periodically. It returns capture outcomes, newly measured video IDs, analyst results and covered-topic count.

```bash
pnpm exec vitest run packages/workflows/src/learning \
  packages/db/test/metrics.test.ts \
  packages/db/test/lessons.test.ts \
  packages/agents/test/analyze-performance.test.ts

pnpm check
```

## Verification

| Check | Result |
|---|---|
| Offline root `pnpm check` | **Passed** |
| ESLint and workspace typechecking | Passed |
| Tests | **708 passed, 47 files** |
| Seeded CLI report and saved-file comparison | Passed |
| Existing fake publisher interface | Passed |
| `git diff --check` | Passed |

## Decisions and remaining integration

- Comparisons use readings captured in the intended checkpoint hour. Late readings remain available for audit. Missed historical counters are never fabricated.
- Lessons compare successive five-video cohorts using seven-day medians. The analyst selects observations whose claims code can independently reproduce.
- Slot advice requires ten distinct videos **per compared hourly band** and reports sample size and range.
- Dry-run lessons and topics stay in separate notes to prevent simulated results influencing live decisions.
- Temporal scheduling and worker registration remain for the lead, since those files were outside my assigned scope. Live platform calls, paid Claude calls, real Postgres and Temporal-server execution remain unverified.
- A temporary CLI smoke test caused pnpm to rewrite local dependency links. I restored them offline, verified that no links still referenced the temporary copy, and reran the successful root check.

All requested source changes remain uncommitted in the working tree.