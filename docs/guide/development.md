# Development

How the code is organised, how to extend each part, which tests to run when, and how work gets built and landed.
The default check runs lint, typechecking and the embedded suite. A passing run ends with `== ci passed`.

## Layout and rules

TypeScript monorepo, pnpm workspaces, no build step: packages export their TypeScript source and run through `tsx`. TypeScript 6.0 (typescript-eslint does not support 6.1 yet). Target Node 22.12 and up; developed and tested on Node 26 only.

Dependencies flow one way: `core` (pure, no I/O) ← `db`, `storage`, `media` ← `agents`, `render`, `publisher` ← `workflows` ← `apps/cli`, `apps/dashboard`. `apps/desktop` wraps the built dashboard, the worker and the database in Electron. Its shell has its own npm lock, and [its README](../../apps/desktop/README.md) covers building it. `packages/agents` must never import the publisher (a test enforces it), so agents cannot reach account tokens.

The rules every change follows (`docs/briefs/common-rules.md`):

- Only `applyVideoEvent` (`packages/db/src/video-state.ts`) changes a video's state, and only through a transition allowed in `packages/core/src/video-state.ts`. A source scan test and a database trigger enforce it.
- Design each activity for replay. Orchestration is a pure, deterministic function that receives its activities, so the same code runs in-process and in Temporal.
- An activity **returns** a value for an outcome a retry cannot fix and **throws** for one it might. Everything it returns is plain JSON.
- Time comes from `rt.clock`, never `Date.now()`. That is what lets `run-day` and the simulations pass days in milliseconds.
- `PUBLISH_MODE` stays `dry_run` in tests and development. Fail closed: no completed review, no publish.

## Adding a CLI command

1. Create `apps/cli/src/commands/<name>.ts` exporting a `Command` (`apps/cli/src/command.ts`): `name`, `usage` (shown after `pnpm studio`), `summary`, `options` in `node:util` `parseArgs` form, and `run(ctx)`.
2. `ctx` gives `values` (flags), `args` (positionals), `rt` (the runtime: `db`, `clock`, `agents`, `store`, `publisher`, `config`, `log`), `out(text)` for stdout and `fail(message)` which writes to stderr and returns 1. Return the exit code.
3. Add one import and one entry to `COMMANDS` in `apps/cli/src/commands/index.ts`. Help lists commands in that order.
4. Put the logic in `packages/workflows` and keep the command thin, so the dashboard can call the same function.
5. Run the command yourself and paste what it printed into the pull request. `apps/cli/src/commands/run-day.test.ts` and `publishing.test.ts` show how to test one.

## Adding a stage or changing one

Look at `packages/workflows/src/research/` and `publishing/` first; they are the pattern.

1. **States.** If the stage needs a new event or state change, add it to `VideoEvent` and `STEPS` or `transition` in `packages/core/src/video-state.ts`, with tests in `packages/core/test/video-state.test.ts`. The 12 states are fixed by the brief; do not add one.
2. **Agent role**, if any: `packages/agents/src/roles/<role>.ts` with a zod schema, a `fixtureKey`, an optional `offline()` answer and an optional `check()`. Add the role to `AgentRole` and its notes to `ROLE_NOTES` in `packages/agents/src/brain/brain.ts`. Record answers under `packages/agents/fixtures/agents/<role>/`. Decide deliberately whether it gets an offline fallback: the reviewer must not.
3. **Activities**: `packages/workflows/src/<stage>/activities.ts`, created from the runtime. Write artifacts with `saveArtifact` and an idempotency key; change state only with `applyVideoEvent` and an idempotency key; map agent errors to holds (`budget_exceeded`, `stage_failed` and so on).
4. **Orchestration**: `packages/workflows/src/<stage>/orchestration.ts`, pure, taking the activities.
5. **In-process binding**: `<stage>/local.ts`, wrapping activities in `withRetries`.
6. **Temporal binding**: register activities in `packages/workflows/src/temporal/activities.ts` and a workflow in `temporal/workflows.ts` or its own file; use an id helper in `temporal/ids.ts` with `START_ONCE`.
7. **Pipeline**: if it belongs in the per-video chain, route it from `packages/workflows/src/pipeline/orchestration.ts`.
8. **Tests**: an offline test with a scripted agent runner (`createOfflineRunner({ script: { role: [...] } })`) and `createTestDb()` from `@studio/db/testing`; a Temporal test as `*.temporal.spec.ts` if it has a workflow.

## Adding a Remotion component

1. Add the id to `COMPONENT_IDS` in `packages/core/src/components.ts`.
2. Create `packages/core/src/parts/<id>.ts` with its props schema, its one-line note for the planner and its limits, and register it in `packages/core/src/parts/index.ts`. The existing parts show the shape.
3. Implement it in `packages/render/src/remotion/components/<name>.tsx`, exporting `{ layout, View }` (`component-types.ts`). Use the design tokens; keep text inside the Shorts and Reels safe area in both aspects (`packages/render/src/layout/safe-area.ts`).
4. Register it in `COMPONENTS` in `packages/render/src/remotion/components/index.ts`. A missing or extra key is a type error.
5. Add sample props in `packages/render/src/samples.ts` so the render tests and previews cover it.
6. Add it to a style's `components` list, or the scene planner will never use it.
7. Run the default check followed by the render suite.

## Adding a style

Insert a `StyleSpec` into `styles` and link it in `brand_styles` (or add it to `packages/db/src/seed.ts`). Details in [brands.md](brands.md#adding-a-style).

## Adding a migration

1. Create `packages/db/migrations/<NNNN>_<name>.sql` with the next number (the last is `0025_service_flags.sql`, so `0026`). The name must match `^\d{4}_[\w-]+\.sql$`.
2. Each file runs once, in order, in its own transaction, under an advisory lock, and is recorded in `schema_migrations`. Never edit an applied migration; add a new one.
3. Every process applies pending migrations at start, and the migration script applies them to the selected database.
4. A new table that holds a creator’s data needs `workspace_id NOT NULL`, forced row-level security, the tenant policy and composite tenant foreign keys. `packages/db/test/tenancy.test.ts` fails without them. The few exceptions are `SERVICE_TABLES` in `packages/db/src/workspaces.ts`.
5. Both drivers must agree: pass jsonb as `JSON.stringify(value)` with `::jsonb`, vectors through `toVector` with `::vector`, dates as dates (the driver converts). Run the Postgres suite to compare drivers.
6. Do not touch the state-guard trigger casually; `state-writer-only.test.ts` and `video-state.test.ts` will tell you if you broke it.

## Package boundaries

Import public package exports. Use the shared folder resolver and the publisher’s settings and factory. The publisher owns vault construction, OAuth, authenticated discovery and mode checks. Keep wake-up rules in `packages/publisher/src/policy.ts` and topic key derivation in `tryLockTopic`. Workflow replay must still understand older histories.

The workspace pins `@remotion/renderer` 4.0.550 with `packages/render/remotion-renderer.patch`. It handles Chrome delivering a response before its extra headers. Check the patch and concurrent browser test on upgrades. [Troubleshooting](troubleshooting.md#rendering) covers text layout.

## Tests

The [script index](../../README.md#every-pnpm-script) distinguishes the default suite from the Postgres, storage, Temporal and browser suites. The browser config includes geometry, styles, concurrent rendering and a production render with a rehearsal script. The dashboard smoke test needs a production build. A Vitest `it.fails` case records a known failure. When the assertion passes, remove that marker. None is left at `041da94`. See [robustness tests](../ROBUSTNESS.md).

## Verification

On 29 December 2026 `pnpm check` passed 181 files and 3,713 tests with no expected failures. `pnpm test:render` passed 18 files and 1,823 tests. For the refresh of this guide at `041da94`, I ran the help, research, inbox, usage, providers, simulation, collector status, report and storage failure commands on clean embedded databases, and built and smoke-tested the dashboard. I did not run a full `run-day`, a render, or the Temporal, Postgres and MinIO suites.

The rest of this section is the log from 21 December 2026, kept as recorded. Commands below show selected output lines. The checked revision was `88fda6d54299a7912d506a02be14c814dc5984ac`. CLI examples used clean PGlite directories in scratch copies. The examples on [operating](operating.md), [brands](brands.md), [data](data.md), [dashboard](dashboard.md), [going live](going-live.md) and [troubleshooting](troubleshooting.md) include the individual command results. The root check invokes lint, recursive typecheck and test in order.

The first completed check ran while several renders and the world builder were using the host. Ten cases exceeded their deadlines. The next check, with rendering stopped, failed on `PROPOSE / D` before the secrets scan could finish. A third invocation in the continuation run passed with default Vitest settings.

```bash
pnpm check
```

Exit 1.

```text
== lint
== typecheck
== test
 ❯ apps/cli/src/commands/publishing.test.ts (6 tests | 2 failed) 80233ms
 ❯ apps/cli/src/commands/operator-audit.verify3.test.ts (3 tests | 1 failed) 51231ms
 ❯ apps/cli/src/commands/run-day.test.ts (3 tests | 2 failed) 88255ms
 ❯ packages/workflows/test/robustness-render.test.ts (2 tests | 1 failed) 146383ms
 ❯ packages/workflows/src/pipeline/pipeline.test.ts (7 tests | 3 failed) 173251ms
 ❯ packages/workflows/src/demo/world.test.ts (2 tests | 1 failed) 674943ms
 Test Files  6 failed | 105 passed (111)
      Tests  10 failed | 1722 passed | 3 expected fail (1735)
   Duration  697.89s (tests 92%, import 7%, transform 1%)
```

```bash
pnpm check
```

Exit 1.

```text
== lint
== typecheck
== test
 ❯ packages/workflows/test/robustness-secrets.test.ts (1 test | 1 failed) 25631ms
 Test Files  1 failed | 110 passed (111)
      Tests  1 failed | 1731 passed | 3 expected fail (1735)
   Duration  166.97s (tests 94%, import 6%)
Error: Frame check failed after two repairs. S6 9:16 words breaks a word across lines ("PROPOSE / D"). Use shorter words on this scene or another component.
```

```bash
pnpm check
```

Exit 0.

```text
== lint
== typecheck
== test
 Test Files  111 passed (111)
      Tests  1732 passed | 3 expected fail (1735)
   Start at  18:59:08
   Duration  112.89s (tests 93%, import 6%, transform 1%)

== ci passed
```
The initial Postgres and stack runs overlapped rendering. In the Postgres run all 26 failures were timeouts. The driver also warned about concurrent queries on a client. The first stack run reported three timeouts and two uncaught Postgres errors with code `57P01`. Vitest associated the errors with the research end-to-end test process. The log does not establish which query closed the connections.

```bash
pnpm test:pg
```

Exit 1.

```text
 ❯ packages/workflows/test/robustness-preflight.test.ts (4 tests | 1 failed) 73300ms
 ❯ packages/workflows/src/production/activities.test.ts (3 tests | 1 failed) 50870ms
 ❯ apps/cli/src/commands/run-day.test.ts (3 tests | 2 failed) 83505ms
 ❯ apps/cli/src/commands/publishing.test.ts (6 tests | 2 failed) 100687ms
 ❯ packages/workflows/src/results/results.test.ts (5 tests | 2 failed) 106297ms
 ❯ packages/agents/test/analyze-performance.test.ts (2 tests | 1 failed) 56492ms
 ❯ packages/workflows/test/robustness-render.test.ts (2 tests | 1 failed) 160552ms
 ❯ packages/workflows/src/pipeline/pipeline.test.ts (7 tests | 5 failed) 196334ms
 ❯ packages/workflows/test/demo-recordings.test.ts (1 test | 1 failed) 30010ms
 ❯ packages/workflows/src/learning/learning.test.ts (8 tests | 4 failed) 201044ms
 ❯ packages/publisher/test/publisher.test.ts (33 tests | 2 failed) 201625ms
 ❯ packages/workflows/test/production-review.verify3.test.ts (14 tests | 3 failed) 240051ms
 ❯ packages/workflows/src/demo/world.test.ts (2 tests | 1 failed) 677222ms
 Test Files  13 failed | 98 passed (111)
      Tests  26 failed | 1706 passed | 3 expected fail (1735)
   Duration  678.50s (tests 97%, import 3%)
(node:28707) DeprecationWarning: Calling client.query() when the client is already executing a query is deprecated and will be removed in pg@9.0. Use async/await or an external async flow control mechanism instead.
```

```bash
pnpm test:stack
```

Exit 1.

```text
 ❯ apps/cli/src/commands/run-day.test.ts (3 tests | 1 failed) 73328ms
 ❯ apps/cli/src/commands/publishing.test.ts (6 tests | 2 failed) 75428ms
 Test Files  2 failed | 109 passed (111)
      Tests  3 failed | 1735 passed | 3 expected fail (1741)
   Duration  439.10s (tests 97%, import 3%)
error: terminating connection due to administrator command
error: terminating connection due to administrator command
     Errors  2 errors
```

Quiet repeats of `pnpm test:pg` and `pnpm test:stack` after production were **not run for this guide** in this continuation: the sandbox refused TCP connections to `127.0.0.1:5432` and `127.0.0.1:9000` (`EPERM`).

```bash
pnpm test:temporal
```

Exit 0.

```text
 Test Files  5 passed (5)
      Tests  17 passed (17)
   Duration  45.52s (tests 91%, import 5%, transform 4%)
```

```bash
pnpm test:render
```

Exit 0.

```text
 Test Files  7 passed (7)
      Tests  845 passed (845)
   Duration  821.74s (tests 99%)
```

```bash
pnpm db:migrate
```

Exit 0.

```text
{"time":"2026-12-21T12:44:24.973Z","level":"info","msg":"database ready","driver":"pglite","applied":["0001_init.sql","0002_scout.sql","0003_progress.sql","0004_scout_polls.sql","0005_review_gate.sql","0006_publisher.sql","0007_research_runs.sql","0008_cleared_package.sql","0009_production.sql","0010_review.sql","0011_publishing.sql","0012_learning.sql","0013_delivery_and_evidence.sql","0014_research.sql","0015_console_indexes.sql","0016_ops.sql","0017_daily.sql","0018_results.sql","0019_publish_timing.sql","0020_gate_binding.sql","0021_hold_reasons.sql"]}
```

```bash
pnpm worker
```

Server output before shutdown.

```text
2026-12-21T12:56:00.251Z [INFO] Worker state changed { sdkComponent: 'worker', taskQueue: 'studio', state: 'RUNNING' }
2026-12-21T12:56:09.029Z [INFO] Worker state changed { sdkComponent: 'worker', taskQueue: 'studio', state: 'STOPPING' }
2026-12-21T12:56:09.030Z [INFO] Worker state changed { sdkComponent: 'worker', taskQueue: 'studio', state: 'DRAINING' }
2026-12-21T12:56:09.034Z [INFO] Worker state changed { sdkComponent: 'worker', taskQueue: 'studio', state: 'DRAINED' }
2026-12-21T12:56:09.034Z [INFO] Worker state changed { sdkComponent: 'worker', taskQueue: 'studio', state: 'STOPPED' }
```

```bash
pnpm studio schedule status
```

Exit 0.

```text
demo  07:00 Asia/Kolkata  active  next 2026-12-22T01:30:00.000Z
```

```bash
pnpm format
```

Exit 0.

```text
tsconfig.json 1ms (unchanged)
vitest.config.ts 2ms (unchanged)
```

```bash
pnpm studio collectors install
```

Exit 0.

```text
Whisper small multilingual SHA256 verified
No broken requirements found.
Collector wheels verified (CPython 3.15, macOS arm64)
Chromium headless shell 161.0.8219.4 installed
Vision frame reader installed
```

## Changes from the earlier manual

This table compares the manual at `88fda6d` with the one before it.

| Earlier problem | Evidence at `88fda6d` |
| --- | --- |
| 1. Packaging stopped all topics | The demo has recorded answers, plus a script-based packaging fallback. See the day and review output and the whole-slate test. |
| 2. Only one source | Five pages in `review/checks.ts` cover the demo. Live review has read cited web pages since 22 December. |
| 3. Chrome response lost | The workspace pins a patch. The concurrent render cases passed as part of all 845 tests in the browser suite. Text wrapping has a separate investigation. |
| 4. Two silent writers | The CLI refused the dashboard’s open database. |
| 5. Port instructions | The old separator still fails. The package README and dashboard guide use the direct flag. |
| 6. Reports in tracked notes | Report printed a path under `.studio/brain/demo/dry_run/reports/`. |
| 7. No daily starter | Schedule reconciliation and Temporal tests exercise daily dispatch and per-video workflow IDs. |
| 8. No brand command, seed overwrote edits | The brand exercise created Field Notes and read its changed start time on a later invocation. The demo insert now uses conflict-do-nothing. |
| 9. Stale sample and no alert sender | The template lists redirects, project, Reddit, Telegram and rotation keys. Pexels is absent. Unconfigured sending was checked and Telegram HTTP is stubbed in tests. |
| 10. Stale milestone summary | The progress status now records the four-topic milestone. The decisions table retains historical entries. The current gate rejects unsure overrides. |

Other corrections include research totals, topic-specific scripts, post recovery, title and cover checks, signing in, shared storage overrides, new migrations, package exports and the distinction between simulated and wall-clock time. The footage editor and the Results screen came later.

## Other command outcomes

The first scratch copy shared a dependency directory. An overlapping install removed modules while these commands were running. The check stopped during lint. The four CLI commands below lost the TypeScript loader. I repeated the commands with separate installs. These were setup failures.

```bash
pnpm check
```

Exit 2.

```text
There was a problem loading formatter: /Users/apple/Developer/Next Startup/piepline-wt/r6-manual-refresh/node_modules/.pnpm/eslint@10.17.0_supports-color@8.1.1/node_modules/eslint/lib/cli-engine/formatters/stylish.js
```

```bash
pnpm studio run-day --brand demo --approve-held
```

Exit 1.

```text
Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'tsx' imported from /private/tmp/manual.sDRu/day/
```

```bash
pnpm studio results --brand demo
```

Exit 1.

```text
Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'tsx' imported from /private/tmp/manual.sDRu/day/
```

```bash
pnpm studio report --brand demo
```

Exit 1.

```text
Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'tsx' imported from /private/tmp/manual.sDRu/day/
```

```bash
pnpm studio inbox
```

Exit 1.

```text
Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'tsx' imported from /private/tmp/manual.sDRu/day/
```

When the temporary Temporal endpoint stopped listening, the same schedule commands and worker failed as follows. The successful run used the same address while the server was up.

```bash
pnpm studio schedule status
```

Exit 0.

```text
demo  unscheduled  07:00 Asia/Kolkata  next —
```

```bash
pnpm studio schedule sync
```

Exit 0.

```text
demo  07:00 Asia/Kolkata  active  next 2026-12-22T01:30:00.000Z
```

```bash
pnpm worker
```

Exit 1.

```text
TransportError: tonic::transport::Error(Transport, ConnectError(ConnectError("tcp connect error", 127.0.0.1:47821, Os { code: 61, kind: ConnectionRefused, message: "Connection refused" })))
```

I also checked empty input, a missing approved video and the live-mode refusal in an empty disposable installation. The first prints usage but exits 1.

```bash
pnpm studio
```

Exit 1.

```text
Studio
Usage:
```

```bash
pnpm studio produce --brand demo
```

Exit 1.

```text
No matching approved video for demo
```

```bash
PUBLISH_MODE=live pnpm studio run-day --brand demo
```

Exit 1.

```text
run-day refuses PUBLISH_MODE=live
```

## Verification limits

These limits describe the 21 December run.

The formatter ran only on a disposable copy. The default suite invoked all three check stages. The two database suites use throwaway databases. The stack was shared, so shutdown and volume removal were **not run for this guide**. In this continuation run, quiet repeats of `pnpm test:pg` and `pnpm test:stack` were **not run for this guide** because the sandbox refused TCP connections to `127.0.0.1:5432` and `127.0.0.1:9000` (`EPERM`); `pnpm check` (111 passed, 1,732 passed, 3 expected failures) and `pnpm studio --help` ran here, while the earlier command outputs above were recorded before the continuation. Live API operations, paid providers, publishing consent, grants, actual key rotation, Telegram delivery, live collector sessions, destructive resets of operator data, system package installation, Postgres backup and restore, dashboard screenshot and budget tools, branch changes and PR commands were **not run for this guide**. The demo-world render option was **not run for this guide**. I used bundled media there and exercised real rendering through production, the day command and the browser suite.

## Other exercises

On a separate database these commands selected the stored research day as JSON and printed the weekly report. The application also accepts the short help flag.

```bash
pnpm studio research --brand demo --day 2026-12-21 --json
```

Exit 0.

```text
{
  "brandSlug": "demo",
  "alreadyRan": true,
  "result": {
    "day": "2026-12-21",
```

```bash
pnpm studio report --brand demo --week 2026-W52
```

Exit 0.

```text
Saved to .studio/brain/demo/dry_run/reports/2026-W52.md
```

```bash
pnpm studio -h
```

Exit 0.

```text
Studio
Usage:
```

The default MinIO service was up by the time the first storage exercise started. That run used the copied environment with an empty database URL. It did not reproduce a storage outage. The browser could not launch for one render and two packages. The other video split `TRANSCRIPTION / ?` across lines. The [closed-port run](troubleshooting.md#a-service-cannot-be-reached) isolates the storage failure.

```bash
DATABASE_URL= pnpm studio run-day --brand demo --approve-held
```

Exit 1.

```text
DRY RUN  demo  2026-12-21  research complete
video                                 title                                                          final state  youtube  instagram  stopped
f04f3a68-ea01-482e-853d-2315f9d6f1da  India’s rules for app stores explained                         needs_human  —        —          production — stage_failed — Rendering failed after retries. Error: Failed to launch the browser process! Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
26519a4a-e042-43b2-836e-9e59e19927c1  Testing Hindi support in open speech models                    needs_human  —        —          production — stage_failed — Frame check failed after two repairs. S2 9:16 headline breaks a word across lines ("TRANSCRIPTION / ?"). Use shorter words on this scene or another component.
83baa418-0f7a-4f1b-93a8-9ec3ad40369a  TypeScript’s Content Mapper and the misplaced error underline  needs_human  —        —          packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
Stopped on a failure: 4
Error: Closed with null signal: SIGABRT
```

In the disk exercise, results and inbox before browser recovery showed no posts and the failed stages. [Operating](operating.md) records the releases, review and resumed run.

```bash
pnpm studio results --brand demo
```

Exit 0.

```text
Tech in 24 · dry_run
Title	Platform	Age	Views	Views per hour	Multiple
No confirmed posts.
```

```bash
pnpm studio inbox
```

Exit 0.

```text
15c487cb-5050-4316-bbe0-b738345f8bc4  India’s satellite internet launch and network coverage  rendered / stage_failed  Packaging failed after retries. Failed to launch the browser process!
Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
```
