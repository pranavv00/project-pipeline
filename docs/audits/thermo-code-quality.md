# Thermo-nuclear code quality review: Studio on `main` (9deb898)

Method: a read-only audit of `packages/*/src` and `apps/*/src`, using `grep` and `git log` for counts and cross-references. I ran no tests. Every claim below comes from reading the code or from a grep whose result is quoted. "Confirmed (grep)" means a command over the tree produced the evidence. "Read only" means I read the code path but did not execute it.

## Verdict

This would not pass review. No file is too large: the largest non-data source file is 530 lines, and the state writer is well guarded by a trigger and `state-writer-only.test.ts`. The cost comes from parallel authorship, in three forms:

- **Delivery rules with no owner.** The rule for when a held publication may resume, and its timing windows, is written five times in two languages (TypeScript and SQL), and the copies have already drifted.
- **A publisher assembled outside its package.** The `publisher` package's composition root is bypassed. The publish path the worker runs is assembled in `workflows` from publisher internals. That builds a second set of live adapters and a second vault, and `PUBLISH_MODE` is read from `process.env` in four places.
- **A package graph that is not real.** `package.json` dependencies do not describe it. 33 relative imports in 16 source files reach into another package's `src/`. About 90 raw SQL calls outside `packages/db` repeat schema knowledge, and some are already copy-pasted.

The code-judo move is the same in each case. Give the concept one home: a typed hold reason with one `resumable` predicate, one publisher factory, subpath exports in place of deep imports. Then delete the copies. None of these fixes needs a new layer.

---

## Fix before the operator goes live

### 1. When a held publication may resume is decided in five places, with stringly-typed reasons, and the copies have drifted

**Where:**
- `packages/publisher/src/service.ts:340-376`: resume conditions for `paused`, `auth` and `account`, the 30-minute and 15-minute windows, and the `unknown` reconcile.
- `packages/workflows/src/publishing/orchestration.ts:12-19, 38-68`: the same windows as `30 * minute`, `15 * minute` and `5`. It wakes on `["paused","unknown","auth","account"]` and on a slot moved for `"quota or rate limit"`.
- `packages/workflows/src/temporal/publishing-dispatch.ts:12-45`: the same rules again, in SQL: `p.status_reason='paused' AND NOT $2`, `p.status_reason IN ('account','auth') AND a.status='active'`, `p.status_reason='unknown' AND p.updated_at <= $4`.
- `packages/workflows/src/publishing/activities.ts:103-121`: `["auth","account"].includes(p.status_reason ?? "")` plus an active-account check.
- `packages/workflows/src/publishing/operator.ts:117-119`: a sixth list, `["account","auth","preflight","brand","processing","unconfirmed","quota"]`.

**Types and storage:**
- `Publication.status_reason` is `string | null` (`packages/db/src/publications.ts:30`), and the column is unconstrained `text` (`migrations/0001_init.sql:229`).
- A closed union already exists: `Failure` in `packages/publisher/src/contracts.ts:131-142`. The db type never uses it.
- `slot_reason` also stores a human sentence that drives control flow. `"quota or rate limit"` is written at `publisher/src/scheduler.ts:210` and matched at `workflows/src/publishing/orchestration.ts:61` and at `apps/cli/src/commands/inbox.ts:41`.
- Accounts do the same thing. `packages/db/src/dashboard.ts:340` matches `status_reason='Paused by operator'`.

**Drift that already exists:**
- `service.publish` resumes an `auth` or `account` hold only when `row.project === c.project` (service.ts:363). Neither the dispatch SQL nor `scheduleVideo` checks the project.
- The inbox's `hint` table (`inbox.ts:44-53`) and `canReleasePublication` disagree about which reasons can be released. For example, `review` and `stale` have hints but cannot be released.

**Cost:** Each future change to a hold reason or to the gating window must be made in TypeScript in three packages and in one SQL string, and the type system checks none of them. Rewording "quota or rate limit" for the operator silently turns off the scheduler yield in `drive()`. This is the exact path that decides whether a post goes out, gets retried or gets doubled.

**Smallest fix:**
1. Move `Failure` into `@studio/core` as `PublicationHold`, type `status_reason` with it, and add a `CHECK` constraint. Make `slot_reason` an enum (`operator | quota | slot`).
2. Export one `resumable(row, account, paused)` and one set of window constants (`GATE`, `IG_GATE`, `STALE_CLAIM`, `UNKNOWN_RECHECK`) from the publisher. Use them in `nextStep`, `scheduleVideo`, `canReleasePublication` and `service.publish`.
3. Narrow the dispatch SQL so it only finds candidates (state and mode), then filter the rows through `resumable` in TypeScript.

Confidence: confirmed (grep, plus reading each site).

### 2. The live publish path is assembled outside the publisher package and builds a second set of adapters and a second vault

**Where:**
- `packages/workflows/src/publishing/publisher.ts:4-6` imports `../../../publisher/src/index`, `../live` and `../service` directly.
- Lines 49-51 build a second `live(context, fetch, clients)` next to the one `createPublisher` already built (`publisher/src/index.ts:53-56`). They then attach `tickOne` from `service.publish`.
- `tickOne` is the only publish entry point the worker and the CLI use (`workflows/src/publishing/activities.ts:115, 136, 148`). `createPublisher().publish` and `.tick()` are reached only by `publisher/src/simulation.ts` and tests.
- `packages/workflows/src/research/graph.ts:12-13, 27-36, 70` builds a third vault for Instagram discovery from `publisher/src/vault`, with a hand-made `Context` (`uploads: 0, units: 0, posts: 0`).
- `vault.ts:84` accepts `previous` keys for rotation. `createPublisher` forwards `options.previousKeys`, but no caller ever sets it, and the `tickOne` adapters do not pass it at all.

**Mode is read in four places:**
- `config.publishMode`
- `createPublisher` re-reading `process.env.PUBLISH_MODE` (`index.ts:34`)
- `publisher/src/http.ts:14`
- `publisher/src/live.ts:55`

Separately, `VAULT_KEY` is read straight from `process.env` in `vault.ts:85`.

**Cost:**
- `live.ts:54` says "Only the package composition root can construct live adapters", and two other packages construct them anyway.
- When key rotation is added, the obvious place (the `createPublisher` options) will not reach the adapters that actually upload.
- A reviewer who checks rule 4 ("only the publisher can decrypt tokens") has to audit `workflows/src/research/graph.ts` as well as the publisher.
- Tests have to mutate `process.env` to flip a mode that `Config` already carries.

**Smallest fix:**
1. Make `createPublisher` return `publish(key)` with the `tick = true` semantics `tickOne` uses, and delete `bindPublisher`'s second `live()` call and `tickOne`.
2. Add `graphReader` (the discovery transport) to the publisher's exports, so `workflows` passes only `db`, `clock` and `store`.
3. Pass `mode` in from `Config`, and keep one `process.env.PUBLISH_MODE === "live"` assertion inside `live()` as the belt-and-braces check.
4. Delete `previousKeys` until rotation is wired end to end.

Confidence: confirmed (grep); impact is read only.

### 3. The package graph in `package.json` is not the real one: 33 deep imports in 16 source files

Running `grep -rnE "from ['\"](\.\./)+(packages/)?[a-z]+/src/" packages/*/src apps/*/src` (tests excluded) finds 33 lines in 16 files. Examples:

- `workflows` imports `publisher`, `media` and `render` internals (`review/activities.ts:40-42`, `production/activities.ts:39-42`, `review/media.ts:5-7`, `pipeline/fixture.ts:10-12`), but `packages/workflows/package.json` declares only `agents`, `core`, `db` and `storage`.
- `render/src/driver/index.ts:14-16` imports `media` and `storage` but declares only `core`.
- The dashboard imports `workflows/src/publishing/operator` (`actions.ts:19`, `app/[[...screen]]/page.tsx:8`), `workflows/src/learning/*`, `agents/src/brain/brain` and `render/src/*`, and does not declare `@studio/workflows`.

The comment at `actions.ts:18` gives the root cause: "Imported by path so the Next bundle does not pull in the Temporal worker". `packages/workflows/src/index.ts` re-exports Temporal clients, Node I/O and pure orchestration through one barrel.

**Cost:**
- Moving or renaming a file inside any package breaks consumers that its `index.ts` does not show.
- `pnpm` workspace ordering and any future build or bundling step see a different graph from the code.
- The "packages export TypeScript source" contract becomes "every file is public".

**Smallest fix:**
1. Add subpath exports, following the pattern `db` already uses for `./testing`: `@studio/workflows/operator`, `@studio/workflows/temporal`, `@studio/media/ffmpeg`, `@studio/render/driver`.
2. Declare the dependencies.
3. Add `no-restricted-imports` with the pattern `**/../*/src/**` to `eslint.config.mjs`, so a deep import fails `pnpm lint` with the fix named in the message.

Confidence: confirmed (grep, `package.json` dump).

### 4. The cross-brand topic-lock key is computed by two copy-pasted functions

**Where:**
- `packages/workflows/src/research/activities.ts:504-511` (`slugOf`)
- `packages/workflows/src/production/local.ts:131-136` (inline). The six-line normalisation is identical in both.

Both copies feed `tryLockTopic`, which is what stops two brands from taking the same topic.

**Cost:** If one copy changes (a different length cap, a different Unicode rule), operator-entered topics and researched topics stop colliding. The same story can then reach two of our channels, which is rule 3's intent. Nothing tests that the two copies agree.

**Smallest fix:** Make `tryLockTopic` derive `topicKey` from the topic text inside `packages/db/src/candidates.ts`, and delete both copies. Alternatively, export one `topicKey()` from `core/text.ts`.

Confidence: confirmed (grep).

### 5. OAuth client settings and `VAULT_KEY` validation are parsed twice, with a "keep the three in step" comment

**Where:**
- `apps/dashboard/src/oauth.ts:34-45` defines `OAUTH_ENV` with the comment "These are the names the publisher binding in packages/workflows/src/publishing/publisher.ts and .env.example use; keep the three in step."
- `packages/workflows/src/publishing/publisher.ts:16-33` hard-codes the same names a second time.
- `VAULT_KEY` validation appears twice: `oauth.ts:29-32` (`validVaultKey`) and `publisher/src/vault.ts:73-78` (`key`).
- Known problem 9 (`.env.example` out of step) is the third copy already drifting.

**Cost:** Adding a platform, or renaming a redirect variable, means editing two packages and one example file by hand. If one is missed, the dashboard says "ready" while the worker throws at bind time, or the reverse.

**Smallest fix:** Export `clientsFromEnv(env)` and `vaultKeyProblem(env)` from `@studio/publisher`, and have both `oauthReadiness` and `bindPublisher` call them. Rule 4 stays satisfied, because only the publisher touches these settings.

Confidence: confirmed (read).

### 6. Half of the Temporal layer is unreachable, and the reachable half runs whole stages inside one activity

**Unreachable outside the temporal specs:**
- `startPipeline` (`temporal/pipeline-client.ts`)
- `pipelineWorkflow`
- `syncResearchSchedules` (`temporal/client.ts:37`)
- `researchWorkflow` and `scheduledResearch` (`temporal/workflows.ts`)
- the `beginResearch`, `completeResearch` and `dispatchResearch` activities

`grep -rlw` finds each name only in its defining file and its sibling. `main.ts` calls only `syncPublishingSchedules`. Known problem 7 ("nothing starts research or production on a schedule") reads as a missing feature, but the code was in fact built, is tested, and is never wired in.

**The wired half:**
- `pipelineActivities.produceStage` runs all of `produceVideo` inside one activity (`pipeline/activities.ts:48-65`), with its own `withRetries`.
- `learnScheduledBrand` runs the whole `learnBrand` orchestration inside one Temporal activity through `runLearning`, which wraps every learning activity in `withRetries` (`learning/activities.ts:179`). Temporal also retries it three times (`temporal/workflows.ts:54`), so one learning activity can be attempted 3 x 3 times.

**Cost:**
- Every change to a pipeline activity must keep two drivers working: `runPipeline` in-process and `pipelineWorkflow`. Only one of them ships.
- "Same code runs in-process and inside Temporal" holds only for research and publishing. Production and learning get no per-step durability from Temporal.
- The worker (dispatch) and the CLI (`run-day` through `runPipeline`) can both drive delivery of the same video, through two timer owners.

**Smallest fix:** Decide before going live.
- If the CLI is the production driver, delete `pipeline-client.ts`, `pipeline-workflows.ts`, the research schedule and dispatch code, and their specs.
- If the worker is the driver, wire `syncResearchSchedules` into `main.ts` and bind `produceVideo` and `learnBrand` as workflows. Drop the nested `withRetries` inside activities in either case.

Confidence: confirmed (grep); the retry multiplication is read only.

---

## Can wait

### 7. About 90 raw SQL calls outside `packages/db`, and the duplicated ones have already forked

**Counts of `.query(` outside `packages/db/src`, tests excluded:** workflows 42, publisher 28, agents 19, dashboard 5, cli 2.

**Copies:**
- The "latest repair event" query is pasted in `workflows/src/production/local.ts:74-81` and `workflows/src/pipeline/activities.ts:56-62`.
- The live-Instagram-account lookup is pasted in `workflows/src/runtime.ts:95-98` and `workflows/src/research/graph.ts:19-24`.
- `autonomy` is written by raw SQL keyed by slug in `apps/cli/src/commands/autonomy.ts:12-15`, while the dashboard uses `setBrandAutonomy`, keyed by id, in `packages/db/src/dashboard.ts:328-334`. The CLI author missed the helper because it lives in a file named after a screen.
- `publishing_waits` is written only from `workflows/src/temporal/activities.ts:41-50`.
- `agents/src/scout/quota.ts` writes `quota_ledger` with `scope='research'`, a value the db `Budget` type (`db/src/quota.ts:3-6`) says cannot exist.

**Cost:** A column rename or a constraint change is a grep across five packages. TypeScript catches none of it.

**Smallest fix:**
- Move the duplicated queries into `packages/db`.
- Move `setBrandAutonomy` and `resumeDemoAccount` out of `db/src/dashboard.ts` into `brands.ts` and `accounts.ts`.
- Widen `Budget.scope` to include `research`.

Do not migrate all 90 calls. Apply "a query used twice lives in db" from now on.

### 8. Errors are routed by matching their message text across packages

**Where:**
- `workflows/src/publishing/activities.ts:18-25` keeps a `permanent` set of six exact strings that `publisher/src/scheduler.ts:83, 99, 120, 124, 145` and `publisher/src/index.ts:74` throw.
- `apps/dashboard/src/actions.ts:35-41` keeps an `explained` prefix list matched against messages thrown in `workflows/src/publishing/operator.ts`.

**Cost:** Rewording an error turns a permanent refusal into three retries and a `publishing_failed` alert, or hides a useful operator message behind "Decision not confirmed".

**Smallest fix:** Throw `Fault` (already the publisher's typed error) with new kinds, or an `OperatorRefusal` class with a `code`. Then match on the type.

### 9. Shape lists repeated where a core constant exists or should

**Video-state groups:**
- `["scheduled","published","measured"]` appears 7 times in TypeScript and 3 times in SQL: `publisher/src/scheduler.ts:196`, `service.ts:112, 365`, `workflows/src/publishing/operator.ts:127`, `activities.ts:103`, `orchestration.ts:38`, `temporal/publishing-dispatch.ts:18-31`.
- `["approved","scripted","planned"]` appears 5 times: `pipeline/activities.ts:50, 58`, `production/local.ts:71, 77, 174`.
- `pipeline/orchestration.ts:14-21` (`stopStage`) re-derives a state-to-stage map that `REWORK_TARGETS` in `core/src/video-state.ts:70-76` already defines in reverse.

**Platforms:** `["youtube","instagram"] as const` is spelled out 8 times (`publisher/src/contracts.ts:47, 69`, `scheduler.ts:122`, `learning/report.ts:101, 153`, `db/src/dashboard.ts:238`, `db/src/lessons.ts:26`, `dashboard/src/learning.tsx:60`), although `Platform.options` exists.

**Publication keys:** The publication idempotency key `id + ":" + platform` is built in 6 places.

**Smallest fix:** Export `DELIVERY_STATES` and `PRODUCTION_STATES` from `core/video-state.ts`, use `Platform.options`, and add a `publicationKey(id, platform)` helper next to `publication()` in db.

### 10. Each stage invented its own outcome envelope, and review overloads `buildPackage` as a failure recorder

**Where:**
- research: `{ok, stop, detail}` (`research/types.ts:58-64`)
- production: `{ok, reason, detail}`
- review: discriminates with `"state" in pkg` (`review/orchestration.ts:13`)
- publishing: `blocked` and `detail`
- learning: `Analysis.stopped`

`review/orchestration.ts:21-24` calls `acts.buildPackage({...pending, failure})` to record a failure, because "The pipeline forwards these three activities only". `buildPackage` now has two meanings (`review/types.ts:29`; `review/activities.ts:200-206` branches on `input.failure`).

**Cost:** Every new stage copies a different pattern for "return, don't throw", and the review activity's contract cannot be read from its name.

**Smallest fix:** Add a `holdReview` activity and forward it. Then define one `StageOutcome = {ok: true, ...} | {ok: false, hold: HoldReason, detail}` in `workflows`, and use it as each stage is next touched.

### 11. Two process bootstraps that open the database and the object store differently

**Seeding:**
- `workflows/src/runtime.ts:72-76` migrates and seeds the demo on every start. Known problem 8 lists the seed overwriting the profile; this finding is about the duplication, not that behaviour.
- `apps/dashboard/src/runtime.ts:12-26` seeds only when the database is empty, and passes its own migrations path.

**Object stores in the dashboard:**
- `publisher()` (`runtime.ts:52-55`) ignores `STUDIO_OBJECT_DIR` and forces disk in dry run.
- `mediaStore()` (line 63) honours `STUDIO_OBJECT_DIR`. The same process can therefore look in two object stores.

**Instagram source selection:** `workflows/src/runtime.ts:83-104` picks the source with a nested ternary over two modes and contains inline SQL.

**Smallest fix:**
- Export one `openStudio(env, overrides)` that the CLI, the worker and the dashboard all call.
- Resolve the store once.
- Move the Instagram source selection into `@studio/agents` `liveSources` / `fixtureSources`, as a table keyed by `(publishMode, sourcesMode)`.

### 12. Fixtures and demos wired into production code as defaults

**Where:**
- `review/activities.ts:100`: `options.readSource ?? offlineSources`. `offlineSources` is the Kestrel demo page, hard-coded in `review/checks.ts:19-22`. The behaviour is known problem 2. The structural point is that the default makes forgetting to wire a real reader silent.
- `runtime.ts:49-61` (`runtimeAgents`) splices `HTTP_FIXTURES/wide` into the agent runner.
- `pipeline/fixture.ts` sits in `src`, but only tests import it.
- There are two publishing simulations: `publisher/src/simulation.ts:123` (`simulate`, exported at `publisher/src/index.ts:88`, used only by `publisher/test/publisher.test.ts`) and `workflows/src/publishing/simulation.ts` (`simulatePublishing`, the CLI one).

**Smallest fix:**
- Make `readSource` a required argument of `createReviewActivities`.
- Move `pipeline/fixture.ts` to `test/`.
- Delete the publisher's `simulate` and its test, or make the CLI one call it. Keep one.

### 13. Activity factories are one 350-470-line closure each, with utilities in the wrong file

**Where:**
- `createResearchActivities` spans `research/activities.ts:61-500`.
- `createReviewActivities` spans `review/activities.ts:92-456`.
- `createProductionActivities` starts at `production/activities.ts:70`.
- `brandDay` and `startOfDay` (time-zone utilities, `research/activities.ts:514-530`) are imported by `production/local.ts:2` and `temporal/activities.ts:4`.
- `research/activities.ts:502` is an identity wrapper: `const approvedDetails = (decision: Approval): Approval => decision;`

**Cost:** One activity cannot be read or tested without the whole closure, and the research file is the import hub for unrelated stages.

**Smallest fix:**
- Move `brandDay` and `startOfDay` to `core/clock.ts`.
- Delete `approvedDetails` and its call at line 364.
- Split each factory into top-level functions `(rt, input)`. The factory then only binds them.

### 14. Small duplicates

- Two in-process "join the running task" maps: `production/local.ts:46` and `pipeline/local.ts:9`.
- Three copies of start-or-join for a workflow: `temporal/client.ts:23-33`, `pipeline-client.ts:11-33` and `publishing-client.ts:20-31`.
- Two schedule reconcilers: `client.ts:37-90` and `publishing-client.ts:36-65`.
- Workflow types are passed as bare strings (`"pipelineWorkflow"`, `"publishingWorkflow"`).

One `startOnce(client, type, id, args, reuse)` helper deletes about 40 lines.

### 15. Tests and documentation of tests

- `workflows/src/production/orchestration.test.ts:30-74` asserts call counts on mocked activities (`toHaveBeenCalledTimes(Math.min(3, failures + 1))`). The sequence is the behaviour here, so this is acceptable. The test would still pass, however, if `complete` were called with the wrong revision. Assert on the returned `ProductionResult` and the arguments of the `hold` call instead.
- The count of expected failures is described inconsistently. `README.md:17` and `PROGRESS.md:17` say 30, while `docs/ROBUSTNESS.md:48, 71, 75` says 15. The tree has three `it.fails` call sites (`robustness-production.test.ts:129`, `robustness-gate.test.ts:242`, `packaging.verify3.test.ts:67`), so any further cases must come from parameterised loops. I did not run them to get the real number.
- One good model to copy: `packages/db/test/state-writer-only.test.ts` scans the source tree for forbidden writes. The same approach, or the lint in finding 3, would stop the deep imports and the duplicated reason lists from coming back.

---

## Remediation order

1. Finding 3 (subpath exports and the lint). It is cheap and stops new drift while the other fixes land.
2. Findings 2 and 5 together: one publisher factory, one place that parses environment settings, the second vault deleted.
3. Finding 1: a typed hold reason, `resumable()`, and shared window constants.
4. Finding 4: the topic key in one place.
5. Finding 6: choose the CLI or the worker as the driver, and delete the other path's dead code.
6. Then findings 7 to 14, opportunistically, each as its file is next touched.

## Not covered

- `packages/render` (6.8k lines), `packages/media` and `packages/storage`. I only checked file sizes; `geo.ts` (618 lines) is coordinate data, which is acceptable.
- `packages/agents/src/roles/*`, `runner/sdk-runner.ts` and `scout/sources/*`. I read their structure, not their logic.
- Dashboard views (`board.tsx`, `channels.tsx`, `learning.tsx`) beyond the grep for repeated state lists.
- Migrations, beyond the `status_reason` column definition.
- Whether the `project` drift in finding 1 can cause a real stuck or doubled publication. I did not build a scenario.
