# Development

How the code is organised, how to extend each part, which tests to run when, and how work gets built and landed.
The gate for every change is `pnpm check`; it needs no Docker, keys or network and must end with `== ci passed`.

## Layout and rules

TypeScript monorepo, pnpm workspaces, no build step: packages export their TypeScript source and run through `tsx`. TypeScript 6.0 (typescript-eslint does not support 6.1 yet). Target Node 22 and up; developed and tested on Node 26 only.

Dependencies flow one way: `core` (pure, no I/O) ← `db`, `storage`, `media` ← `agents`, `render`, `publisher` ← `workflows` ← `apps/cli`, `apps/dashboard`. `packages/agents` must never import the publisher (a test enforces it), so agents cannot reach account tokens.

The rules every change follows (`docs/briefs/common-rules.md`):

- Only `applyVideoEvent` (`packages/db/src/video-state.ts`) changes a video's state, and only through a transition allowed in `packages/core/src/video-state.ts`. A source scan test and a database trigger enforce it.
- Each stage is an idempotent activity. Orchestration is a pure, deterministic function that receives its activities, so the same code runs in-process and in Temporal.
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
2. Add its props schema to `COMPONENT_PROPS` and a one-line note for the planner to `COMPONENT_NOTES` in `packages/core/src/scene.ts`.
3. Implement it in `packages/render/src/remotion/components/<name>.tsx`, exporting `{ layout, View }` (`component-types.ts`). Use the design tokens; keep text inside the Shorts and Reels safe area in both aspects (`packages/render/src/layout/safe-area.ts`).
4. Register it in `COMPONENTS` in `packages/render/src/remotion/components/index.ts`. A missing or extra key is a type error.
5. Add sample props in `packages/render/src/samples.ts` so the render tests and previews cover it.
6. Add it to a style's `components` list, or the scene planner will never use it.
7. `pnpm check`, then `pnpm test:render`.

## Adding a style

Insert a `StyleSpec` into `styles` and link it in `brand_styles` (or add it to `packages/db/src/seed.ts`). Details in [brands.md](brands.md#adding-a-style).

## Adding a migration

1. Create `packages/db/migrations/<NNNN>_<name>.sql` with the next number (the last is `0012_learning.sql`, so `0013`). The name must match `^\d{4}_[\w-]+\.sql$`.
2. Each file runs once, in order, in its own transaction, under an advisory lock, and is recorded in `schema_migrations`. Never edit an applied migration; add a new one.
3. Every process applies pending migrations at start, and `pnpm db:migrate` applies them to `DATABASE_URL`.
4. Both drivers must agree: pass jsonb as `JSON.stringify(value)` with `::jsonb`, vectors through `toVector` with `::vector`, dates as dates (the driver converts). Run `pnpm test:pg` to prove it on real Postgres.
5. Do not touch the state-guard trigger casually; `state-writer-only.test.ts` and `video-state.test.ts` will tell you if you broke it.

## Tests

| Command | Runs | Needs | When |
| --- | --- | --- | --- |
| `pnpm check` | Lint, typecheck, then `pnpm test` | Nothing | Before every commit. On this revision: 72 files, 846 passed, 30 expected failures, about 100 s. |
| `pnpm test` | `packages/*/{src,test}/**/*.test.ts(x)` and the same in `apps/`, on embedded PGlite | Nothing | While working |
| `pnpm test:pg` | The same suite on the compose Postgres | `pnpm stack:up` | After a migration or a query change |
| `pnpm test:stack` | The same suite on Postgres and MinIO | `pnpm stack:up` | After a storage change, before landing |
| `pnpm test:render` | `packages/render/test/*.render.ts`: stills, compositions, a full production | A headless browser (downloaded once) | After a render, component or token change |
| `pnpm test:temporal` | `*.temporal.spec.ts`: research, publishing, pipeline and health workflows | A Temporal test server (downloaded once) | After a workflow change |
| `pnpm --filter @studio/dashboard smoke` | Builds nothing; starts the built dashboard on a temporary database and fetches every route | `pnpm --filter @studio/dashboard build` first | After a dashboard change |

"Expected failures" are `it.fails` tests that pin known gaps (from `docs/ROBUSTNESS.md` and the verification passes). When you fix one, its test starts passing, vitest reports it as a failure, and you turn it into a plain test.

We ran only `pnpm check` for this guide. `docs/ROBUSTNESS.md` records that `test:render` partly failed in a sandbox with `MachPortRendezvousServer … Permission denied (1100)` when Chrome could not register its processes.

## How work is built and landed

Studio is built by agents. A lead session writes shared contracts and merges; worker agents take whole packages, each in its own git worktree beside the repo (`../piepline-wt/<name>`) on a branch `wt/<name>`, from a brief in `docs/briefs/<name>.md` that starts by pointing at `docs/briefs/common-rules.md`. A different model family then attacks each merge with adversarial tests (the `*.verify*.test.ts` files). Workers do not commit; the lead does.

To land a worker's branch, from the main checkout:

1. In the worktree: `pnpm install && pnpm check`. Do not trust the worker's report; run it.
2. Commit there: `git add -A && git commit`.
3. In the main checkout: `git merge --no-ff <branch>`. Conflicts land in `index.ts` export lists, `apps/cli/src/commands/index.ts`, `package.json` scripts and `pnpm-lock.yaml`: keep both sides, then `pnpm install`. Run `pnpm check`, `pnpm test:stack`, `pnpm test:render`, `pnpm test:temporal`.
4. Raise it as a pull request without rewriting a commit: `scripts/land-pr.sh <branch> <head-sha> <merge-sha> "<title>" <body-file>`. It pushes the branch to `pranavv00/project-pipeline`, opens the PR, pushes `main` to the merge commit, waits up to a minute for GitHub to mark the PR merged, then deletes the branch.
5. The PR body is written from the real diff: `scripts/pr-unit.sh <units-dir> <name> <base-sha> <head-sha> <lead-notes>` collects the diff (without the lockfile, fixtures and binary files), the file list, the commits and our notes for the writer briefed in `docs/briefs/pull-request-writer.md`.

Never add a "Generated with" line to commits or PRs (brief). Whether to keep the `Co-Authored-By` trailer is still an open question in `PROGRESS.md`.

The worktrees in use are listed by `git worktree list`. Many old ones from finished work are still there.
