Read `docs/briefs/common-rules.md` before anything else and follow it.

Goal: every robustness requirement in `docs/BRIEF.md` is proven by a named test on the merged tree, or reported as a real gap. `PROGRESS.md` has a table "Robustness requirements and where each is tested" that is mostly empty, and `docs/audits/audit-e2e.report.md` section 3 has an older audit of the same rows made before five branches were merged.

## Yours

New test files only, named `robustness-*.test.ts`, under the `test/` folder of the package each one exercises (Temporal ones as `robustness-*.temporal.spec.ts` under `packages/workflows/test/`), and `docs/ROBUSTNESS.md`.

Not yours: source files. Other workers are editing `packages/workflows/src/pipeline/`, `packages/agents` and `apps/dashboard` right now. If a requirement is not met, do not fix the source: write the test that shows it, mark it `it.fails` or `it.todo` with a one-line reason so `pnpm check` stays green, and report it. The one exception is the render requirement below.

## Build

1. For each row of the table (and any requirement in `docs/BRIEF.md` the table misses), find the tests that already prove it on `main`. Read the test, do not trust its name. A requirement counts as proven only if the test goes through the real orchestration or the real database rule, not a mock of the thing being tested.
2. Where proof is missing or partial, write the test. Pay most attention to these, which the earlier audit marked weak:
   - Render crash: per-scene checkpoint and resume, and a hung render killed by a time limit. Read `packages/workflows/src/production/` and `packages/render/src/`. Prove that a crash after scene N resumes at scene N+1 without re-rendering earlier scenes, and that a render that never returns is killed and the video ends somewhere the operator can see. If neither exists, this is the one place you may add source: put it in `packages/render/src/` and `packages/workflows/src/production/` with the smallest change that works, and list every line you touched.
   - One workflow id per video and one per brand per day, for production and publishing, not only research.
   - The account health check actually firing every 6 hours on the worker.
   - Fail closed end to end: for every way a review can be missing, stale, unavailable or bound to a replaced package, the video cannot reach `scheduled` or a platform.
   - Secrets: scan the logs and the database rows a full simulated run produces for anything that looks like a token.
   - The same video can never reach two channels; a lesson needs 10 videos of evidence; sensitive topics always reach `needs_human` in every autonomy mode.
3. Run `pnpm check`, `pnpm test:stack` (the Docker stack is up on localhost: Postgres 5432, MinIO 9000), `pnpm test:temporal` and `pnpm test:render`, and record the counts.
4. Write `docs/ROBUSTNESS.md`: the full table with, per requirement, the test file and test name that proves it and a status of Done, Part (say what is missing) or Gap. Below it, list each gap with what would close it.

## Final message

As in the common rules, plus the finished table.
