Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else.

Goal: milestone M6 of Studio, an agent-run video studio: the system measures what it published and learns from it. Results flow back into the next day's decisions.

## Read as well

`packages/publisher/README.md` (the adapters can read a post's stats; the fakes return deterministic ones), `packages/core/src/video-state.ts` (`published` to `measured`), the `metrics` and `lessons` tables in `packages/db/migrations/0001_init.sql` (a lesson cannot be stored with fewer than 10 videos of evidence), `brain/demo/lessons.md` and `brain/demo/topics-covered.md`, and row 7 of "Improvements adopted from the reference reel" in `PROGRESS.md`.

## Yours

`packages/agents/src/roles/analyze-performance.ts` with tests and recordings, `packages/workflows/src/learning/`, `packages/db/src/metrics.ts` and `lessons.ts` with tests, `packages/db/migrations/0013_learning.sql` if needed, `apps/cli/src/commands/report.ts`.

## Build

1. **Measuring**: stats for each publication at 24 hours, 72 hours and 7 days, stored once per checkpoint. After the 7-day checkpoint the video becomes `measured`. Each video gets a plain above-or-below verdict per metric against its own brand's median at the same checkpoint. Simulated posts are never mixed with real ones.
2. **The performance analyst** (role `performance_analyst`): from a brand's measured videos it proposes lessons, each a short specific statement with the videos behind it. Code refuses a lesson with fewer than 10 videos of evidence, or one whose evidence does not show what it claims. An accepted lesson is stored and appended to the brand's `lessons.md` in the brain, and a covered topic to `topics-covered.md`, so the next day's editor and writer read them.
3. **Experiments**: one variable at a time per brand (hook style, length, thumbnail style, posting hour), and no conclusion before 10 videos.
4. **Slot advice**: compare same-age results by posting time band per brand and platform; suggest a slot only with at least 10 videos behind it, and say the sample size and the spread. With too little evidence, say so and keep the configured slots.
5. **`pnpm studio report --brand <slug> [--week YYYY-Www]`**: one page per brand with what grew, what dropped, what the system will change, and what needs an operator decision. Markdown to stdout and saved under the brand's brain folder.

## Tests

Each checkpoint stored once however often it runs; `measured` only after the 7-day checkpoint; a lesson with 9 videos refused and with 10 accepted; a lesson whose evidence contradicts it refused; slot advice withheld under 10 videos; the report for a seeded brand with 14 days of simulated posts; and dry-run metrics never appearing in a live total.

## Rules for this run

Six workers are building other parts of this repo at the same time, each in its own worktree, so stay inside the files listed as yours. Where you must touch a shared file (`packages/workflows/src/index.ts`, `packages/db/src/index.ts`, `packages/agents/src/roles/index.ts`, `apps/cli/src/commands/index.ts`, a `package.json`), only append lines. Read `docs/BRIEF.md` first (the spec; its non-negotiable rules and robustness requirements bind you), then `PROGRESS.md` (architecture, decisions, and "Improvements adopted from the reference reel").

How this codebase works, so you follow it: a video is a row that moves through 12 states, and only `applyVideoEvent` (`packages/db/src/video-state.ts`) may change one. Each stage is an idempotent activity. Orchestration is a pure, deterministic function that takes its activities as an argument, so the same code runs in-process and inside Temporal: study `packages/workflows/src/research/` (`types.ts`, `orchestration.ts`, `activities.ts`) and `packages/workflows/src/local.ts`, and build yours the same way. Activities return a value for outcomes a retry cannot fix and throw for ones it might. Everything an activity returns is plain JSON. Time comes from `rt.clock`, never the system. A CLI command is one file under `apps/cli/src/commands/` plus one line in `commands/index.ts` (see `research.ts`).

`pnpm check` must pass from the repo root when you finish, with no network. Tests that need a headless browser go behind `pnpm test:render`; tests that need a Temporal server go behind `pnpm test:temporal`. Check current official docs before coding against any external API or library and cite the URL in a comment. Do not run `git commit`; leave your changes in the working tree for the lead. Write readable code: clear names, a one-line doc comment on each exported function, a comment where the reason is not obvious.

Your final message: what you built file by file in a line or two each, every contract or schema you changed, the commands to run it and what they print, the test results, and anything left undone or unverified.
