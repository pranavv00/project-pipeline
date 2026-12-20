Read `docs/briefs/common-rules.md` before anything else and follow it.

Goal: one video travels from research to a measured dry-run post in a single run. Every stage of Studio now exists on `main` as a tested part (research, production, review, publishing, learning), but nothing chains them. You are building the chain.

## Yours

`packages/workflows/src/pipeline/` (new), additions under `packages/workflows/src/temporal/` for the per-video pipeline and the learning schedule, their tests, `apps/cli/src/commands/run-day.ts`, and a new migration in `packages/db/migrations/` only if you truly need one (next free number is 0013).

Not yours: `packages/agents` (another worker is adding recorded packager, reviewer and analyst answers for the demo slate there, and offline fallbacks), `apps/dashboard`, and the existing stage orchestrations except for small, additive changes you must list in your final message.

## Build

1. **Per-video pipeline orchestration**, pure and deterministic like the others: from `approved`, run production (`packages/workflows/src/production/`), then packaging and the review loop (`packages/workflows/src/review/`, at most 3 send-backs, then `needs_human`), then publishing (`packages/workflows/src/publishing/`), then measuring at the 24 hour, 72 hour and 7 day checkpoints (`packages/workflows/src/learning/`). Reuse the existing orchestrations; do not copy their logic. Whenever a stage ends in `needs_human` or `failed` the pipeline stops there and reports where and why. It must be resumable: running it again on the same video picks up from the video's current state and repeats nothing already done.
2. **In-process runner** with an injectable clock and timers, so a test and the CLI can pass days in milliseconds.
3. **Temporal**: a per-video pipeline workflow using `productionWorkflowId` in `packages/workflows/src/temporal/ids.ts` (one workflow id per video, a double trigger does nothing). Decide and explain how it relates to the existing per-video publishing workflow and its dispatcher so a video is never driven by two workflows at once. Register the learning run (`runLearning`) as a schedule on the worker, the same way the account health check is registered. Tests behind `pnpm test:temporal`.
4. **`pnpm studio run-day --brand <slug> [--day YYYY-MM-DD] [--approve-held] [--limit N]`**: runs today's research for the brand, then takes each approved topic through the pipeline to a dry-run post and its measurements, on a manual clock for the waits, and prints one line per video per stage plus a final table: video, title, final state, each platform's publication status, and where it stopped if it did. The demo brand is on `approve_all`, so without `--approve-held` the command stops honestly at the two operator gates and says which `pnpm studio approve` commands to run next. `--approve-held` records an operator sign-off through the existing operator helpers in `packages/workflows/src/publishing/operator.ts` (never by bypassing the gate), and prints that it did so. It must refuse to run with `PUBLISH_MODE=live`.
5. A second `run-day` on the same day changes nothing and says so.

## Known break to work with

On `main` today, `pnpm studio produce` on a real demo topic works, but `pnpm studio review --video <id>` on that video ends in `needs_human / stage_failed: Unable to build a valid package`, because the packager has no recorded answer for real demo topics (`packages/workflows/src/review/activities.ts` around line 270). The other worker is fixing that in `packages/agents`. Until it is merged, write your tests with a scripted agent runner, and report exactly how far `run-day --brand demo --approve-held` gets on real demo data in your worktree.

## Tests

One end-to-end test through your in-process runner with fakes for the agents and the fake platforms: research to `measured`, asserting each state in order, exactly one publication per platform, and three measurement checkpoints. Then: a failed review sent back and fixed; three send-backs ending in `needs_human`; a kill switch during publishing; resuming after a crash between stages repeats no stage; a double trigger does nothing (in-process and Temporal); `run-day` twice in one day.
