Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else.

Goal: milestone M4 of Studio, an agent-run video studio: reviewed videos are scheduled and published with nothing missed and nothing posted twice. The publisher package is built (`packages/publisher`, with a full handoff in `packages/publisher/README.md`; read it first). You are wiring it into the workflows and giving the operator commands.

## Yours

`packages/workflows/src/publishing/`, additions under `packages/workflows/src/temporal/` for publishing, their tests, new files under `apps/cli/src/commands/` for the commands below, the runtime wiring the publisher needs in `packages/workflows/src/runtime.ts` (add fields; do not change existing ones), `packages/db/migrations/0011_publishing.sql` if needed.

## Build

1. **Publishing orchestration and activities**, from `reviewed` to `published`: take the next free slot per platform, re-check freshness 30 minutes before the slot, publish at the slot, confirm the post is public 15 minutes later, and give the video `publish_confirmed` once every publication has settled and at least one is confirmed. Every failure path the publisher defines (quota moved to the next slot, auth error holding one platform while the other goes ahead, unknown outcome looked up before retry, kill switch, stale topic, missing review, replaced package, failed preflight) must end in a state the operator can see and act on, never a retry loop. Waits are timers passed in as activities or sleeps the runner provides, so the in-process runner can use a manual clock.
2. **Temporal**: a per-video publishing workflow with one workflow id per video (see `packages/workflows/src/temporal/ids.ts`), so a double trigger does nothing, plus the account health check every 6 hours as a schedule. Tests behind `pnpm test:temporal`.
3. **Live Instagram research**: when `PUBLISH_MODE` is `live`, hand the scout the publisher's Business Discovery reader. In `dry_run` it keeps the fixture reader.
4. **Operator commands**: `inbox` (everything in `needs_human`, with why and what can be done), `approve <video>`, `reject <video> --reason`, `release <video> --to <state>`, `kill-switch on|off|status`, `accounts` (status, token age, quota, last health check), `autonomy --brand <slug> --mode <mode>`, and `simulate --days 14 [--faults]`, which runs the 14-day simulation through your orchestration with a manual clock and prints, per platform, expected, posted, held, missed and doubled. The clean run must show zero missed and zero doubled.

## Tests

Each robustness requirement in the brief that mentions publishing, exercised through your orchestration, not only the publisher: a second publish refused; unknown outcome looked up; quota moved to the next slot with no further attempt; auth error on one platform while the other publishes; kill switch on and released; one workflow id per video with a double trigger doing nothing; the health check pausing an account; the 14-day run clean and with faults; and each operator command changing state only through `applyVideoEvent`.

## Rules for this run

Six workers are building other parts of this repo at the same time, each in its own worktree, so stay inside the files listed as yours. Where you must touch a shared file (`packages/workflows/src/index.ts`, `packages/db/src/index.ts`, `packages/agents/src/roles/index.ts`, `apps/cli/src/commands/index.ts`, a `package.json`), only append lines. Read `docs/BRIEF.md` first (the spec; its non-negotiable rules and robustness requirements bind you), then `PROGRESS.md` (architecture, decisions, and "Improvements adopted from the reference reel").

How this codebase works, so you follow it: a video is a row that moves through 12 states, and only `applyVideoEvent` (`packages/db/src/video-state.ts`) may change one. Each stage is an idempotent activity. Orchestration is a pure, deterministic function that takes its activities as an argument, so the same code runs in-process and inside Temporal: study `packages/workflows/src/research/` (`types.ts`, `orchestration.ts`, `activities.ts`) and `packages/workflows/src/local.ts`, and build yours the same way. Activities return a value for outcomes a retry cannot fix and throw for ones it might. Everything an activity returns is plain JSON. Time comes from `rt.clock`, never the system. A CLI command is one file under `apps/cli/src/commands/` plus one line in `commands/index.ts` (see `research.ts`).

`pnpm check` must pass from the repo root when you finish, with no network. Tests that need a headless browser go behind `pnpm test:render`; tests that need a Temporal server go behind `pnpm test:temporal`. Check current official docs before coding against any external API or library and cite the URL in a comment. Do not run `git commit`; leave your changes in the working tree for the lead. Write readable code: clear names, a one-line doc comment on each exported function, a comment where the reason is not obvious.

Your final message: what you built file by file in a line or two each, every contract or schema you changed, the commands to run it and what they print, the test results, and anything left undone or unverified.
