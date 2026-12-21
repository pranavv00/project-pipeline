Implemented the pipeline, CLI, Temporal workflow and hourly learning schedule. **The scripted end-to-end run reaches `measured`.** The real demo stops at the known packager failure, with no publication attempted.

### Verification

| Command | Result |
|---|---|
| `pnpm check` | 782 tests passed across 59 files. Lint and typecheck passed. |
| `pnpm test:temporal` | 9 tests passed across 3 files. |
| `git diff --check` | Passed. |

Tests cover ordered state transitions, three measurement checkpoints per platform, duplicate triggers, review repairs, exhausted send-backs, kill-switch recovery, crash recovery, operator approvals and same-day replay.

### Real demo output

```sh
pnpm studio run-day --brand demo --day 2026-12-21 --limit 1
```

```text
DRY RUN  demo  2026-12-21  research complete
336bd612-af55-4965-9519-936621037bcc  research awaiting_operator
336bd612-af55-4965-9519-936621037bcc  pnpm studio approve 336bd612-af55-4965-9519-936621037bcc
```

```sh
pnpm studio run-day --brand demo --approve-held
```

All four topics recorded operator approval, completed production and reached packaging. The final table, abbreviated for readability, was:

| Video | Title | Final state | YouTube | Instagram |
|---|---|---|---|---|
| `336bd612` | India’s rules for app stores explained | needs_human | — | — |
| `beea7d66` | Testing Hindi support in open speech models | needs_human | — | — |
| `2fae6061` | India’s satellite internet launch and network coverage | needs_human | — | — |
| `d7e584d1` | TypeScript’s Content Mapper and the misplaced error underline | needs_human | — | — |

Each reported the same stop:

```text
packaging — stage_failed — Unable to build a valid package.
```

Running the command again printed:

```text
Nothing changed.
```

The installed Chrome failed to launch in this sandbox. I completed the real renders using the cached Remotion headless shell through `REMOTION_BROWSER_EXECUTABLE`.

### Files changed

| File | Change |
|---|---|
| `pipeline/orchestration.ts` | Deterministic stage routing, review loop, stop reporting and measurement waits. |
| `pipeline/activities.ts` | Durable resume boundaries, repair context and checkpoint selection. |
| `pipeline/local.ts` | Injectable timers and duplicate-trigger joining. |
| `pipeline/fixture.ts`, `pipeline/pipeline.test.ts` | Scripted agents, encoded test media and end-to-end coverage. |
| `temporal/pipeline-workflows.ts` | Per-video pipeline and scheduled learning workflows. |
| `temporal/pipeline-client.ts` | Start, duplicate joining and resumption after operator release. |
| `temporal/activities.ts`, `ids.ts`, `publishing-client.ts`, `workflows.ts` | Worker bindings, workflow exports and hourly schedule registration. |
| `test/pipeline.temporal.spec.ts` | Duplicate, release, schedule and dispatcher-race integration tests. |
| `production/activities.ts` | Optional repair context and fresh artifact keys for rejected work. |
| `packages/workflows/src/index.ts` | Added pipeline exports. |
| `apps/cli/src/commands/run-day.ts`, `run-day.test.ts`, `index.ts` | CLI command, registration, approval and replay tests. |

### Contracts and ownership

- Added `runPipeline`, `videoPipeline`, `pipelineActivities`, `startPipeline` and their supporting types.
- Extended `ProductionOptions` with optional repair context. Existing stage orchestration functions remain unchanged.
- No migration, schema change or new dependency.
- Temporal uses `productionWorkflowId` for the pipeline. Both the pipeline and dispatcher join the existing publishing workflow through `startPublishing`. Only that publishing workflow drives delivery. The integration test verified one upload per platform when the dispatcher wins the race.
- Learning runs hourly, alongside the existing worker schedules.

**Remaining dependency:** the real demo needs the other worker’s recorded agent answers and offline fallbacks. I did not verify the real slate beyond packaging, live publishing, or `pnpm test:stack`. No agents or dashboard files were changed, and nothing was committed or pushed.