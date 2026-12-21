Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Other workers are running. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end. You cannot run `git commit` from your sandbox; leave your changes uncommitted.

Goal: this branch refactors Studio's publish path so each rule has one home, and claims to change no behaviour. An independent reviewer compared it with `main` decision by decision. The token path did not get weaker. But two things did change, and three loose ends remain. Fix the five findings, and nothing else.

You are in the worktree of the branch (`wt/q1-publisher-boundary`); the work under review is its last commit. The review, with file and line, is `/Users/apple/Developer/Next Startup/piepline/docs/audits/thermo-publisher-boundary.md`. Read it first, then confirm each finding yourself. If one is wrong, say so with the evidence.

## Yours

The same files as the refactor: `packages/publisher/`, `packages/workflows/src/publishing/`, `packages/workflows/src/temporal/publishing-*.ts`, `packages/workflows/src/runtime.ts` (key rotation wiring only), `packages/db/migrations/0021_hold_reasons.sql`, `packages/db/src/publications.ts`, `.env.example`, and their tests.

## Fix

1. **A publishing workflow that is already running must replay after this change (finding 1).** The workflow code now reads `row.canResume`, which recorded activity results from before the change do not have, and compares `slotReason` with `"quota"`, where older results hold `"quota or rate limit"`. Replaying an open run then takes a different branch, which Temporal reports as nondeterminism, and the run is stuck; a later post for the same video is never sent. Make the workflow take the same decisions as before for a result recorded before this change: use Temporal's patching API as its docs describe, or read old results by their old shape. Add a replay test: record a history with the code on `main` (or build one by hand that matches what `main` records) for a video with one platform held and one still to send, and replay it against the new workflow code. Check the current Temporal TypeScript docs for how to test replay.
2. **A hold with no reason stays held (finding 2).** The migration rewrites a missing reason to `'state'`, and the operator's whole-video release requeues every held row whose reason is not `unknown` or `lookup_failed`. Before, a missing reason was skipped by that release; now it is requeued. Map a missing reason to a value the release still leaves alone, and test it.
3. **Key rotation works outside tests, or is not claimed (finding 3).** `previousKeys` reaches the adapters, but nothing supplies it in a real run. Wire it from one environment setting through the runtime to `createPublisher`, document it in `.env.example` in one line, and keep the test that the example file and the code agree. A test rotates the key: a token sealed under the old key is still read, and a new token is sealed under the new one. No key may reach a log, an error or the database.
4. **The dispatcher does not build the vault (finding 4).** It reads `rt.publisher.project`, which constructs the live publisher, so a broken `VAULT_KEY` or OAuth setting stops the whole dispatch at the first held row. On `main` the dispatcher never touched the vault. Read the project without building anything that decrypts.
5. **The project setting is read in one place (finding 5).** The operator's release reads it from `process.env`, the worker from the runtime's environment, and the dispatcher from the publisher. Give it one source that all three use.

## Tests

On behaviour: the replay test above; a legacy hold with no reason left alone by a whole-video release after the migration; the key rotation test; a dispatch that completes with a deliberately broken `VAULT_KEY` when no row needs the publisher; one test that the three callers see the same project.

## Finishing

`pnpm check` must pass. Run `pnpm test:temporal`, `pnpm studio simulate --days 14` and `pnpm studio simulate --days 14 --faults` and paste what they printed. Your final message: for each finding, confirmed or not; what you changed, file by file; the test and command output; what you did not check. Correct the sentence in `docs/reports/q1-publisher-boundary.md` that says key rotation was wired through the worker binding.
