Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else.

Goal: milestone M2 of Studio, an agent-run video studio: one command turns an approved topic into a finished MP4 with no manual edits. The parts exist; you are joining them and building the render driver.

The parts: the writer, scene planner and frame check (`packages/agents/src/roles/write-script.ts`, `plan-scenes.ts`, `check-frames.ts`); voice, music, loudness, mux and preflight (`packages/media`); the Remotion compositions and Node API (`packages/render/src/index.ts`: `bundleProject`, `COMPOSITION_IDS`, `videoProps`, `stillProps`, `loadTokens`); storage (`packages/storage`); scene timing (`timeScenes`, `RenderInput` in `packages/core/src/media.ts`).

## Yours

`packages/render/src/driver/`, `packages/workflows/src/production/`, their tests, `apps/cli/src/commands/produce.ts`, `packages/db/migrations/0009_production.sql` and `packages/db/src/production.ts` if you need them.

## Build

1. **Render driver.** Bundle once. For each aspect ratio the style asks for, render the `Video` composition scene by scene (a frame range per scene), keep each finished scene on disk under a key that changes when its input changes, then join the scenes, mix the narration with the music bed, normalise loudness, mux, run preflight, and store the MP4 and one still per scene in the object store. A crash must resume: scenes already rendered are not rendered again. A hung render is killed by a time limit and reported, never left running. Pass Remotion `licenseKey: "free-license"`. Take the renderer as an injected dependency so tests can count calls and simulate a crash or a hang without a browser.
2. **Production orchestration and activities**, from `approved` to `rendered`: write the script, plan the scenes, voice it, render, then the frame check on one frame per scene. A failed frame check sends the video back to the scene planner with the problems (`visual_check_failed`), at most twice, then it goes to the operator. An agent out of budget or answering out of schema, or a stage that keeps failing, holds the video in `needs_human` with a reason the operator can read. Every artifact is saved with an idempotency key and every state event with one, so a retried activity changes nothing. Keep a progress line current with `setVideoProgress`. Store with the scene plan a snapshot of the style spec and design tokens it was rendered with.
3. **`pnpm studio produce --brand <slug> [--video <id>] [--topic "<text>"]`.** It produces the brand's next approved video, or the one named. With `--topic` it opens a video for that topic and approves it as the operator, so the demo needs no earlier step. It prints each stage as it finishes and the paths of the finished files. On the demo brand, offline, with no keys, this one command must end with real MP4s in 9:16 and 16:9 that play, have sound and burned-in captions.

## Tests

Resume after a simulated crash (finished scenes are not rendered again); a hung render killed by its time limit; the orchestration against fake activities for the happy path, the frame-check loop and each hold; activities run twice changing nothing; and, behind `pnpm test:render`, the real end-to-end run producing MP4s whose duration, size, codecs and loudness are checked with ffprobe.

## Rules for this run

Six workers are building other parts of this repo at the same time, each in its own worktree, so stay inside the files listed as yours. Where you must touch a shared file (`packages/workflows/src/index.ts`, `packages/db/src/index.ts`, `packages/agents/src/roles/index.ts`, `apps/cli/src/commands/index.ts`, a `package.json`), only append lines. Read `docs/BRIEF.md` first (the spec; its non-negotiable rules and robustness requirements bind you), then `PROGRESS.md` (architecture, decisions, and "Improvements adopted from the reference reel").

How this codebase works, so you follow it: a video is a row that moves through 12 states, and only `applyVideoEvent` (`packages/db/src/video-state.ts`) may change one. Each stage is an idempotent activity. Orchestration is a pure, deterministic function that takes its activities as an argument, so the same code runs in-process and inside Temporal: study `packages/workflows/src/research/` (`types.ts`, `orchestration.ts`, `activities.ts`) and `packages/workflows/src/local.ts`, and build yours the same way. Activities return a value for outcomes a retry cannot fix and throw for ones it might. Everything an activity returns is plain JSON. Time comes from `rt.clock`, never the system. A CLI command is one file under `apps/cli/src/commands/` plus one line in `commands/index.ts` (see `research.ts`).

`pnpm check` must pass from the repo root when you finish, with no network. Tests that need a headless browser go behind `pnpm test:render`; tests that need a Temporal server go behind `pnpm test:temporal`. Check current official docs before coding against any external API or library and cite the URL in a comment. Do not run `git commit`; leave your changes in the working tree for the lead. Write readable code: clear names, a one-line doc comment on each exported function, a comment where the reason is not obvious.

Your final message: what you built file by file in a line or two each, every contract or schema you changed, the commands to run it and what they print, the test results, and anything left undone or unverified.
