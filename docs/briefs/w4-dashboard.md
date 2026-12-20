Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else.

Goal: milestone M5 of Studio, an agent-run video studio: the operator's dashboard, six screens on real data. One person runs every brand from here, so it has to show what needs them without hunting.

## Read as well

The "Dashboard screens" section of `docs/BRIEF.md` (the six screens and the eight UI qualities to check against), `docs/REEL-ANALYSIS.md` sections 2D to 2H and 5 (what the reference tool's screens show and what to do better), and rows 2 to 6 of "Improvements adopted from the reference reel" in `PROGRESS.md`. Data lives in `packages/db` (`videos`, `video_progress`, `candidates`, `scout_polls`, `research_runs`, `reviews`, `artifacts`, `publications`, `accounts`, `alerts`, `system_flags`, `agent_runs`); the brain graph comes from `brainGraph` in `packages/agents/src/brain/brain.ts`; styles from `listStyles` and the render package's `stylePreview`.

## Yours

`apps/dashboard/` (new, Next.js; check the current Next.js docs for the version on npm), `packages/db/src/dashboard.ts` for read queries with tests, `packages/db/migrations/0012_dashboard.sql` if needed.

## Build

- **Today**: a board across all brands with columns Ideas, Being made, Needs you, Scheduled, Posted today; a date heading with one sentence of totals; a strip of each brand's slots per platform with their status; cards that show the reason to act without opening them, and the current progress line for videos being made. Approve and reject update at once, then sync, and roll back with a message if the server refuses. Videos and platform publications are counted separately.
- **Autopilot**: per source today, items read, new, refreshed and the last successful check, telling apart no new items, unavailable, not configured and no successful check today; then every idea with its verdict and reason.
- **Brain**: a graph of each brand's notes around the controller's; clicking a note opens the markdown; search, keyboard navigation and a plain list as an alternative.
- **Styles**: each format with its spec, component set, a preview and recent performance.
- **Controller**: health per channel first (connected or paused and why, last check, last confirmed post, next slot, autonomy mode, quota), then the approval queue with the six scores and reasons and the actions the state machine allows for that video, taken from `releaseTargets`, never hard-coded.
- **Accounts**: connect through OAuth (the publisher has the pure parts; in `dry_run` say so plainly and connect a fake account), token age, quota bars, pause per account.
- On every screen: a DRY RUN or LIVE badge from server config, and the kill switch.
- Every write goes through the existing functions (`applyVideoEvent` and the publisher's and db's own functions) in server actions. The dashboard never writes a state column itself.
- The eight qualities, each handled on purpose: optimistic updates, state persistence and restoration, focus management, graceful degradation, progressive disclosure, tabular figures, adjustable autonomy, trust calibration. Write a short section for `PROGRESS.md` saying how each was handled, and put it in your report for the lead to add.

A plain, dense, readable interface. No decoration that hides a number.

## Tests

Read queries against a seeded database; the server actions refusing what the state machine refuses; and a script that starts the app on a seeded embedded database, requests every route, and checks each returns its real data. Say how to run the app and what each screen should show on the demo brand.

## Rules for this run

Six workers are building other parts of this repo at the same time, each in its own worktree, so stay inside the files listed as yours. Where you must touch a shared file (`packages/workflows/src/index.ts`, `packages/db/src/index.ts`, `packages/agents/src/roles/index.ts`, `apps/cli/src/commands/index.ts`, a `package.json`), only append lines. Read `docs/BRIEF.md` first (the spec; its non-negotiable rules and robustness requirements bind you), then `PROGRESS.md` (architecture, decisions, and "Improvements adopted from the reference reel").

How this codebase works, so you follow it: a video is a row that moves through 12 states, and only `applyVideoEvent` (`packages/db/src/video-state.ts`) may change one. Each stage is an idempotent activity. Orchestration is a pure, deterministic function that takes its activities as an argument, so the same code runs in-process and inside Temporal: study `packages/workflows/src/research/` (`types.ts`, `orchestration.ts`, `activities.ts`) and `packages/workflows/src/local.ts`, and build yours the same way. Activities return a value for outcomes a retry cannot fix and throw for ones it might. Everything an activity returns is plain JSON. Time comes from `rt.clock`, never the system. A CLI command is one file under `apps/cli/src/commands/` plus one line in `commands/index.ts` (see `research.ts`).

`pnpm check` must pass from the repo root when you finish, with no network. Tests that need a headless browser go behind `pnpm test:render`; tests that need a Temporal server go behind `pnpm test:temporal`. Check current official docs before coding against any external API or library and cite the URL in a comment. Do not run `git commit`; leave your changes in the working tree for the lead. Write readable code: clear names, a one-line doc comment on each exported function, a comment where the reason is not obvious.

Your final message: what you built file by file in a line or two each, every contract or schema you changed, the commands to run it and what they print, the test results, and anything left undone or unverified.
