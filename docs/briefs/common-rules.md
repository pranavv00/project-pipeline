# Rules every worker follows

Read `docs/BRIEF.md` first (the spec; its non-negotiable rules and robustness requirements bind you), then `PROGRESS.md` (architecture, decisions).

Other workers are building other parts of this repo at the same time, each in its own worktree, so stay inside the files your brief lists as yours. Where you must touch a shared file (`packages/workflows/src/index.ts`, `packages/db/src/index.ts`, `packages/agents/src/roles/index.ts`, `apps/cli/src/commands/index.ts`, a `package.json`), only add lines, in the style already there.

How this codebase works, so you follow it:

- A video is a row that moves through 12 states, and only `applyVideoEvent` (`packages/db/src/video-state.ts`) may change one.
- Each stage is an idempotent activity. Orchestration is a pure, deterministic function that takes its activities as an argument, so the same code runs in-process and inside Temporal. Study `packages/workflows/src/research/` and `packages/workflows/src/publishing/` and build yours the same way.
- Activities return a value for outcomes a retry cannot fix and throw for ones it might. Everything an activity returns is plain JSON. Time comes from `rt.clock`, never the system.
- A CLI command is one file under `apps/cli/src/commands/` plus one import and one entry in `commands/index.ts`.
- Agents never see account tokens. `PUBLISH_MODE` stays `dry_run`. Fail closed: no completed review, no publish.

Finishing:

- `pnpm check` must pass from the repo root, with no network. Tests that need a headless browser go behind `pnpm test:render`; tests that need a Temporal server go behind `pnpm test:temporal`.
- Run the commands you built yourself and paste what they printed. A passing unit test is not proof that the command works on real demo data.
- Check current official docs before coding against any external API or library and cite the URL in a comment.
- Do not run `git commit` or `git push`; leave your changes in the working tree for the lead.
- Write readable code: clear names, a one-line doc comment on each exported function, a comment only where the reason is not obvious.

Your final message: what you built file by file in a line or two each, every contract or schema you changed, the commands to run it and what they printed, the test results, and anything left undone or unverified. Say plainly what you did not check.
