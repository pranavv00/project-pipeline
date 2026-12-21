Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

The machine is heavily loaded by other workers rendering video. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: nothing in Studio starts a brand's day by itself. `pnpm worker` dispatches publishing, checks account health and runs learning, but research and production start only when the operator types `pnpm studio run-day` (README, "Known problems" 7). The brief says "every day the system researches, writes, renders, packages, reviews, schedules and publishes". You are making that true.

## Read as well

`packages/workflows/src/pipeline/` (what `run-day` runs in-process), `packages/workflows/src/temporal/` (`workflows.ts` for research, `pipeline-workflows.ts`, `publishing-workflows.ts`, `ids.ts` for the one-id-per-brand-per-day and one-id-per-video rules, `worker.ts`), `apps/cli/src/commands/run-day.ts`, and `docs/guide/how-it-works.md`.

## Yours

A new `packages/workflows/src/daily/`, additions under `packages/workflows/src/temporal/`, a new `apps/cli/src/commands/schedule.ts`, `packages/db/migrations/0017_daily.sql` if needed, and their tests. Change the existing stage orchestrations only by adding to them.

## Build

1. **The day as a workflow.** One Temporal workflow per brand per local day that does what `run-day` does: research, then for each approved topic up to the brand's `dailyVideos`, production, review and scheduling, through the per-video workflow that already exists. Same workflow id rule as research, so a second trigger for the same brand and day does nothing.
2. **A schedule per active brand**, at a local start time taken from the brand profile (add the field with a sensible default; say what you chose and why). Paused brands get none, and the kill switch stops publishing as it does today but does not stop research or production.
3. **Holds do not stall the day.** On `approve_all` every topic waits for the operator. The day's workflow must not block on that: it finishes its own work, and when the operator later approves a held video from the CLI or the dashboard, that video's own workflow picks it up and carries it on. Find out how approval reaches a held video today and make sure a Temporal run continues from it; if it does not, fix that.
4. **`pnpm studio schedule status | sync`**: what is scheduled for each brand and when it next runs; `sync` creates, updates and removes schedules to match the brands. The worker syncs on start.
5. A day that fails part-way (an agent out of budget, a render that keeps failing) ends with every video in a state the operator can see in `inbox`, and an alert. Never a silent stop.

## Tests

Behind `pnpm test:temporal`: a double trigger doing nothing; a paused brand not scheduled; a held topic approved later being produced without anyone running `run-day`; a worker restart in the middle of a day resuming, not repeating; and the in-process `run-day` and the Temporal day giving the same outcome on the demo brand's recorded fixtures. In `pnpm check`: the orchestration against fake activities.
