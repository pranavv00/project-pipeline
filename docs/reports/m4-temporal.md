Implemented the Temporal research binding with SDK 1.28.0. Manual and scheduled starts share one workflow ID per brand per local day. Duplicate triggers reuse the existing execution without repeating activities.

## Verification

| Check | Result |
|---|---|
| `pnpm check` | **Passed** — lint, typecheck, 383 tests |
| `pnpm test:temporal` | **Passed** — 6 integration tests |
| Worker SIGINT shutdown | Passed — drained, exit code 0 |
| Worker SIGTERM shutdown | Passed — drained, exit code 0 |

The integration tests ran against Temporal’s native local test environment on Apple silicon, without Compose. They cover duplicate starts during and after execution, two transient failures followed by success, fixture parity, final agent stops, schedule reconciliation, and scheduled/manual deduplication across a timezone boundary.

## Files changed

Under `packages/workflows/src/temporal/`:

| File | Implementation |
|---|---|
| `ids.ts` | Research and production workflow IDs, schedule IDs, shared queue and duplicate policies. |
| `workflows.ts` | Deterministic binding to `researchBrandDay`, activity timeouts, retries and scheduled dispatch. |
| `activities.ts` | Runtime-backed activities, heartbeats and `research_runs` persistence. |
| `client.ts` | `startResearch` and `syncResearchSchedules`, including paused-brand handling. |
| `worker.ts` | Worker factory registering the workflow bundle and activities. |
| `main.ts` | Executable worker entry point and resource cleanup. |

Also added `test/research.temporal.spec.ts`, `test/vitest.temporal.ts`, SDK dependencies in `packages/workflows/package.json`, exports in `src/index.ts`, and the two root scripts.

No changes were needed in `orchestration.ts`, `activities.ts` under research, `local.ts`, or `runtime.ts`.

## Temporal decisions and documentation

- **Bundling.** `workflowsPath` bundles the workflow entry point when the worker starts. Prebuilt bundles are also supported. The successful webpack output confirmed that the only application modules in the sandbox were `workflows.ts` and `research/orchestration.ts`. Runtime and activity imports there are type-only. [Worker options](https://typescript.temporal.io/api/interfaces/worker.WorkerOptions)
- **Activities and retries.** `proxyActivities` supplies typed activity calls. I used three attempts, 500 ms initial backoff and a doubling coefficient. Ordinary thrown errors are retryable unless marked non-retryable or excluded by error type. Returned stops complete successfully. [Core application](https://docs.temporal.io/develop/typescript/core-application) · [Retry policy](https://typescript.temporal.io/api/interfaces/common.RetryPolicy) · [Application failures](https://typescript.temporal.io/api/classes/common.ApplicationFailure)
- **Timeouts.** Scout gets 10 minutes, agent calls 15 minutes, admission 2 minutes, and short database operations 30 seconds. Long-running scout and agent calls heartbeat every 15 seconds with a one-minute heartbeat timeout. [Activity options](https://typescript.temporal.io/api/interfaces/common.ActivityOptions)
- **Workflow IDs.** `USE_EXISTING` returns the running execution. `REJECT_DUPLICATE` refuses another execution after closure, including failures, during namespace retention. The client returns the existing handle for that rejection. Completed database records provide an additional safeguard beyond retention. [Workflow ID policies](https://docs.temporal.io/workflow-execution/workflowid-runid)
- **Schedules.** Temporal appends a timestamp to scheduled workflow IDs and supplies `TemporalScheduledStartTime`. A small dispatcher converts that timestamp to the brand’s local day and uses the same research starter as manual triggers. [Schedules](https://docs.temporal.io/schedule) · [TypeScript schedule API](https://docs.temporal.io/develop/typescript/workflows/schedules)
- **Testing.** The time-skipping server lacks native ARM support and requires Rosetta on Apple silicon. `createLocal()` runs the full CLI-backed server and supports Schedules. [TestWorkflowEnvironment](https://typescript.temporal.io/api/classes/testing.TestWorkflowEnvironment)
- **Shutdown.** The SDK handles SIGINT and SIGTERM by default. The entry point closes the connection and runtime after draining. [Runtime options](https://typescript.temporal.io/api/interfaces/worker.RuntimeOptions)

## Open items for the lead

- **Dependency integration.** `pnpm-lock.yaml` and `pnpm-workspace.yaml` were outside my ownership. Regenerate the shared lockfile at integration. pnpm also reported ignored build scripts for `@swc/core` and `protobufjs`. Both suites passed with dependency scripts disabled.
- **Fixture ordering.** The existing scout breaks equal-score, equal-time ties using video UUIDs. Independent fixture databases can therefore produce different editorial decisions. The parity tests assign identical sequential video IDs and compare candidates by recorded source identity, preserving the full ranking and verdict checks.
- **Scheduling.** The exported reconciliation function accepts an explicit `HH:mm` local time. The worker does not independently choose an operator schedule.
- **Production.** The production ID and shared worker structure are ready. The production workflow itself remains for its assigned milestone.

All changes are uncommitted in the working tree.