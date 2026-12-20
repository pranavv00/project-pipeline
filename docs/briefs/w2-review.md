Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else.

Goal: milestone M3 of Studio, an agent-run video studio: packaging and the review gate. No video reaches the publisher without a pass from a reviewer that took no part in making it. Done when a deliberately wrong script is blocked and a fixed one passes.

## Read as well

`packages/core/src/review.ts` (the six checks, `routeReview`), `packages/db/src/reviews.ts`, `packages/core/src/video-state.ts` (the review gate: `review_recorded`, `review_passed`, `review_sent_back`, the hold reasons, `MAX_REWORKS`), `packages/db/src/video-state.ts` (what the state writer verifies against stored reviews and the cleared package), `brain/controller/review-rubric.md`, and the design's review table in `docs/design.pdf` page 10 if you can read it.

## Yours

`packages/core/src/package.ts` (new: the package contract) and additions to `packages/core/src/review.ts`; `packages/agents/src/roles/package-video.ts` and `review-video.ts` with tests and recordings; a `Thumbnail` composition and its Node API under `packages/render/src/remotion/thumbnail/` and `packages/render/src/thumbnails.ts`; `packages/workflows/src/review/`; `apps/cli/src/commands/review.ts`; `packages/db/migrations/0010_review.sql` if needed.

## Build

1. **The packager**: 10 titles scored down to 1 (under 60 characters, no clickbait the video does not pay off), a description with a summary and every source, tags, hashtags, and 3 thumbnail variants (at most 4 words each) rendered as Remotion stills from the brand's tokens. Saved as the `package` artifact with the thumbnails beside it. The package records which render versions it was built from.
2. **The reviewer** (role `reviewer`). Its input type holds only the finished video (frames sampled from the render and the captions as shown), the package, and the source list. It never receives the brief, the script object, the plan, or any note from the stages that made the video; enforce that in the type and in a test. It scores facts, originality, policy, brand fit, quality and sameness from 1 to 5 with a reason for any score under 4, says whether it is confident, and picks a thumbnail. Code, not the agent, then decides: every check at 4 or above is a pass; anything lower goes back to the stage that owns it (`routeReview`); not confident means `reviewer_unsure`; unreachable means `reviewer_unavailable`. Both hold the video for the operator. Fail closed everywhere.
   Checks that do not need a model run in code and can only lower a score: each claim against its cited source (fetch through an injected source reader with an offline implementation over recorded pages), copied wording against the source, loudness, duration and aspect ratio per platform, and sameness of scene order against the brand's last 10 videos.
3. **Review orchestration and activities**, from `rendered` to `reviewed`: package, review, store the review against the package artifact (`saveReview`, then `review_recorded`), then act. Pass: by autonomy mode, `approve_all` holds for the operator (`awaiting_approval`), `approve_flagged` holds only if the video ever scored under 4, `automatic` passes; a sensitive video always holds. Send back: `review_sent_back`, at most 3 times, then `review_exhausted`. Mark the video flagged the first time any score is under 4.
4. **`pnpm studio review --video <id>`**, and **`pnpm studio review-demo`**, which shows the milestone offline: it takes a video with a correct script, plants a wrong figure in one claim, runs the review and shows it blocked and sent back to the writer with the reason, then restores the figure and shows it pass.

## Tests

Each route (pass, each send-back stage, exhausted after 3, unsure, unavailable) ending in the right state with the review stored; each autonomy mode; a sensitive video held in `automatic`; the reviewer's input containing nothing from the making stages; a wrong claim caught offline and the corrected one passing; a package whose title is over length or whose thumbnail has 5 words refused; and the state writer refusing a pass when the package was replaced after review.

## Rules for this run

Six workers are building other parts of this repo at the same time, each in its own worktree, so stay inside the files listed as yours. Where you must touch a shared file (`packages/workflows/src/index.ts`, `packages/db/src/index.ts`, `packages/agents/src/roles/index.ts`, `apps/cli/src/commands/index.ts`, a `package.json`), only append lines. Read `docs/BRIEF.md` first (the spec; its non-negotiable rules and robustness requirements bind you), then `PROGRESS.md` (architecture, decisions, and "Improvements adopted from the reference reel").

How this codebase works, so you follow it: a video is a row that moves through 12 states, and only `applyVideoEvent` (`packages/db/src/video-state.ts`) may change one. Each stage is an idempotent activity. Orchestration is a pure, deterministic function that takes its activities as an argument, so the same code runs in-process and inside Temporal: study `packages/workflows/src/research/` (`types.ts`, `orchestration.ts`, `activities.ts`) and `packages/workflows/src/local.ts`, and build yours the same way. Activities return a value for outcomes a retry cannot fix and throw for ones it might. Everything an activity returns is plain JSON. Time comes from `rt.clock`, never the system. A CLI command is one file under `apps/cli/src/commands/` plus one line in `commands/index.ts` (see `research.ts`).

`pnpm check` must pass from the repo root when you finish, with no network. Tests that need a headless browser go behind `pnpm test:render`; tests that need a Temporal server go behind `pnpm test:temporal`. Check current official docs before coding against any external API or library and cite the URL in a comment. Do not run `git commit`; leave your changes in the working tree for the lead. Write readable code: clear names, a one-line doc comment on each exported function, a comment where the reason is not obvious.

Your final message: what you built file by file in a line or two each, every contract or schema you changed, the commands to run it and what they print, the test results, and anything left undone or unverified.
