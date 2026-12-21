Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Other workers may be running. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: three loose ends that make Studio easy to break by accident. One setting is honoured by the dashboard and ignored by the CLI. One test fails when the machine is busy. And packages reach into each other's internals, so moving a file breaks code its package does not know about.

## Yours

Package manifests and `index.ts` export lists across `packages/` and `apps/`, the ESLint config, `packages/workflows/src/runtime.ts`, `apps/cli/src/main.ts`, `apps/dashboard/src/runtime.ts`, `packages/workflows/test/robustness-render.test.ts`, the files whose imports you change, and their tests. Change imports and exports only; do not change what any module does.

## Do

1. **One place decides where the embedded database and the object folder are.** `.env.example` documents `STUDIO_EMBEDDED_DIR` and `STUDIO_OBJECT_DIR`. The dashboard honours both (`apps/dashboard/src/runtime.ts`). The CLI and the worker ignore them and always use `.studio/pglite` and `.studio/objects`. An operator who sets either gets a dashboard and a CLI on different databases with no error, which is the same failure the embedded-database lock was added to stop. Put the resolution in one function, use it from the dashboard, the CLI and the worker, and test that all three resolve the same folders with the settings set and unset.
2. **A test that depends on how busy the machine is.** `packages/workflows/test/robustness-render.test.ts`, "resumes production at scene two after a crash without repeating the first clip or still", asserts an exact number of render calls. With another render using the CPU it failed with 4 calls where it expects fewer, and passed alone a minute later: a slow attempt was retried. Find what timing the count depends on and take it out of the wall clock's hands (inject the limit, or assert what the code's user can observe: the first clip and still are not rendered again, and the video finishes). Keep what the test proves. Then look for the same pattern in the other tests that render or count attempts, and fix those too.
3. **No package imports another package's internals.** A code-quality review (`docs/audits/thermo-code-quality.md`, finding 3) counted 33 relative imports in 16 source files that reach into another package's `src/`. A test added since allows 16 such imports into the publisher by name (`packages/publisher/test/`). The root cause is stated in `apps/dashboard/src/actions.ts`: the workflows package's main entry also exports Temporal code, so the dashboard imports by path to keep the worker out of its bundle. Give each package the entry points its consumers need through `exports` in its `package.json` (the pattern `packages/db` already uses for `./testing`), declare every dependency a package uses in its own manifest, change the imports, and add a lint rule that fails on any import that leaves a package through a relative path. Then empty the publisher test's allow list. The dashboard's size budget (`pnpm --filter @studio/dashboard budget`) must still pass; that is the proof the worker stayed out of its bundle.

## What must not change

Behaviour. Every existing test passes without changing what it asserts, apart from the one in step 2. `pnpm check`, `pnpm test:temporal`, the dashboard build and its budget all pass; run each and paste the result.
