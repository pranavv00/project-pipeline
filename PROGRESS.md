# Studio: progress log

Studio is an agent-run video studio. For each brand (one YouTube channel paired with one Instagram account) it researches rising topics, writes an original script, renders a video, packages it, reviews it with an independent agent, schedules it, publishes it through official APIs, then measures results and learns.

The spec is `docs/BRIEF.md` (the operator's brief, which wins) and `docs/design.pdf` (the system design).

**Status:** M0 done. M1 in progress. Started 2026-12-21.

## Milestones

- [x] **M0 Scaffold.** Monorepo, docker-compose, migrations, state machine with tests, CI script.
  - [x] pnpm workspace, TypeScript, ESLint, Vitest, `scripts/ci.sh`
  - [x] `packages/core`: ids, brand profile, style spec, video state machine, config, redacting logger
  - [x] `packages/db`: migrations for all tables, pg and embedded drivers, the single video-state writer, demo seed
  - [x] `docker-compose.yml`: Postgres with pgvector, MinIO, Temporal
  - [x] Tests green on both drivers, compose stack boots, migrations apply to real Postgres
- [ ] **M1 Research.** Scout, analyst, editor-in-chief, topic memory.
  - Done when `pnpm studio research --brand demo` prints approved topics with briefs from recorded fixtures.
- [ ] **M2 Production.** Writer, scene planner, 15 Remotion components, voice, render, vision check.
  - Done when one command produces a finished MP4 with no manual edits.
- [ ] **M3 Packaging and review.** Packager, thumbnails, reviewer loop.
  - Done when a deliberately wrong script is blocked and a fixed one passes.
- [ ] **M4 Publishing.** Vault, fake and live adapters, scheduler, quota ledger, every robustness test.
  - Done when a 14-day simulated run shows zero missed and zero double posts.
- [ ] **M5 Dashboard.** Today, Autopilot, Brain, Styles, Controller, Accounts, all on real data.
- [ ] **M6 Learning.** Performance analyst, lessons, weekly report.

## How to run

```bash
pnpm install
pnpm check         # lint, typecheck, test. Needs no Docker and no keys.

pnpm stack:up      # Postgres, MinIO, Temporal. Waits until healthy.
cp .env.example .env
pnpm db:migrate    # applies migrations, seeds the demo brand
pnpm test:pg       # the same tests against real Postgres
pnpm stack:down
```

What you should see after M0: `pnpm check` ends with `== ci passed`. `pnpm db:migrate` logs `database ready` with `"applied":["0001_init.sql"]` the first time and `"applied":[]` after that. Temporal's UI is at http://localhost:8233 and the MinIO console at http://localhost:9001 (user `studio`, password `studio-local-secret`).

## The plan

### Architecture in one page

A video is one row in `videos` that moves through 12 states. One module owns every state change. Each stage is an idempotent activity, and one orchestration function per workflow calls those activities in order. The same orchestration code runs in two places: inside a Temporal workflow for the real system, and in-process for the CLI and tests. The stage logic exists once.

```
scout → analyst → editor-in-chief → writer → scene planner → producer → packager → reviewer → scheduler → publisher → performance analyst
candidate          approved          scripted  planned         rendered   packaged   reviewed   scheduled   published   measured
```

`failed` and `needs_human` sit beside that line. The reviewer can send a video back to the stage that caused a low score, at most 3 times.

### Packages

| Package | Holds |
| --- | --- |
| `packages/core` | zod schemas, the state machine, shared types, config, logger. No I/O. |
| `packages/db` | SQL migrations, drivers (Postgres and embedded PGlite), queries, the single video-state writer |
| `packages/agents` | Agent runner over the Claude Agent SDK, one role per stage, fixture replay for offline runs |
| `packages/render` | Remotion project, 15 components, design tokens per brand, voice, captions, FFmpeg checks |
| `packages/publisher` | Token vault, YouTube and Instagram adapters (live and fake), quota ledger, scheduler |
| `packages/workflows` | Orchestration, activities, Temporal workflows and worker |
| `apps/cli` | The `pnpm studio` command |
| `apps/dashboard` | Operator UI in Next.js |
| `brain/` | Linked markdown notes per brand, plus `brain/controller/` for shared rules |

### Robustness requirements and where each is tested

Every row needs a test before M4 is done. "Part" means some of the row is covered and the rest lands with a later milestone.

| Requirement | Test | Status |
| --- | --- | --- |
| Idempotent activities; one key per video and platform; second publish refused | `packages/db/test/video-state.test.ts` (same key applied once), `schema.test.ts` (one publication per video per platform) | Part |
| Upload timeout with unknown outcome: look on the channel before any retry | | |
| Quota or rate-limit error: move to next slot, never loop | | |
| Auth error: pause account, alert, other platforms continue, video held | | |
| Render crash: per-scene checkpoint and resume; hung render killed by time limit | | |
| One workflow ID per video and one per brand per day | | |
| Per-video token and time budget for agents | | |
| Circuit breaker per research source | | |
| Fetched web text is data; research agents have no publish tools; zod or retry | | |
| Preflight of codec, duration, size, aspect ratio per platform | | |
| Devanagari fonts bundled; pronunciation dictionary; numbers in words (lakh, crore) | | |
| Account health check every 6 hours | | |
| Kill switch; autonomy mode per brand; new brands start on approve_all | `packages/db/test/schema.test.ts` (new brand defaults to approve_all) | Part |
| Secrets only in .env and the vault; logs redact tokens | `packages/core/test/config-log.test.ts` (redaction; PUBLISH_MODE goes live only on the exact word) | Part |
| No code outside the state machine changes a video's state | `packages/db/test/state-writer-only.test.ts` (source scan), `video-state.test.ts` (database trigger) | Done |
| At most 3 send-backs, then needs_human | `packages/core/test/video-state.test.ts` | Done |
| Fail closed: no path to scheduled without a completed review | `packages/core/test/video-state.test.ts` (every move from an unreviewed hold explored), `packages/db/test/video-state.test.ts` | Part |
| Sensitive topics always go to needs_human | `packages/core/test/sensitive-text.test.ts` (keyword floor in English, Devanagari and romanised Hindi) | Part |
| A lesson needs at least 10 videos of evidence | `packages/db/test/schema.test.ts` (check constraint) | Part |

### Who builds what

Three builders work on this repo. The lead (Claude Fable 5.2) writes the shared contracts and merges everything. Two kinds of worker take whole packages, never more than three at once.

| Worker | Takes | Why |
| --- | --- | --- |
| Astra 6.3 (Codex CLI, medium) | Spec-heavy, test-driven backend: research sources and scoring, voice and FFmpeg tooling, publisher, scheduler, Temporal workflows, robustness tests | Its reported edge is on terminal-driven tasks with a pass or fail check |
| Opus 5.5 (medium) | Claude Agent SDK code and prompts, Remotion components, dashboard UI | It knows the Agent SDK and has the docs skill; visual and prose judgment |
| Each reviews the other's milestone | | A second opinion should come from a different model family |

## Improvements adopted from the reference reel

Astra 6.3 read the reference reel frame by frame at high effort and matched it against the brief and the plan. The full report is `docs/REEL-ANALYSIS.md`. These are the changes taken from it, in the order of value it gave them.

| # | Change | Lands in | Status |
| --- | --- | --- | --- |
| 1 | The review gate cannot be clicked past. A video held because the reviewer never ran cannot be approved; the operator can run the review again, send it back or reject it. | `packages/core/src/video-state.ts` | Done |
| 1b | A passing review is bound to the exact render and package versions it saw. The scheduler and the publisher both check for a matching pass, so replacing a render voids the approval. The operator's own approval is stored as a sign-off against the same versions. | M3 (review), M4 (dispatch check) | Planned |
| 2 | Research is recorded per poll, not only per day: for each brand and source, when it ran, how it ended, and how many items were fetched, new, refreshed and duplicate. Autopilot shows "84 new, 316 refreshed, last successful check 12 min ago" and tells apart no new items, unavailable, not configured and no successful check today. A metadata read is never called a watched reel. | M1 (records), M5 (screen) | In progress |
| 3 | Today is the daily operating screen: a date heading with one sentence of totals, a strip of each brand's slots per platform with their status, and five lanes whose cards show the reason to act without opening them. Videos and platform publications are counted separately, so a YouTube success beside an Instagram hold stays visible. | M5, with a progress record written from M1 on | Planned |
| 3b | A progress line per video in production ("Checking the brief against its sources"), kept apart from the 12 states. | M2 | Planned |
| 4 | Controller opens with a health row per channel: connected or paused and why, last check and its age, last confirmed public upload, next slot, daily output against target, autonomy mode, quota, and whether a worker is alive. Every publication records whether it ran in dry_run or live, so simulated posts never count toward live health or performance. DRY RUN or LIVE and the kill switch stay visible on every screen. | M4 (records), M5 (screen) | Planned |
| 5 | Styles are versioned, and each video keeps a snapshot of the style version and brand tokens it was rendered with, so results are credited to the right version. Each style has a preview rendered from our own demo assets. | M2 (snapshot, previews), M5 (screen) | Planned |
| 6 | The brain helps explain decisions: each agent run records which notes it read, and opening a note shows the recent decisions that used it. The graph gets search, keyboard navigation and a plain list as an alternative. | M1 (record), M5 (screen) | In progress |
| 7 | Posting-time advice is earned, not claimed: each publication keeps its slot time, actual public time, weekday, style version and why the slot was chosen. A suggested slot needs at least 10 videos behind it and shows its sample size. | M4 (records), M6 (advice) | Planned |
| 8 | Optional: a daily allowance of automatic approvals per brand ("auto-approved 0 of 1 used today"), as a finer trust dial than the three autonomy modes. | M4 or M5 | Not decided |

Not taken, on purpose: X and LinkedIn as research sources (no official source the brief allows), the spider animation, the comment-for-access funnel, and any promise of reach.

## What works

- The video state machine: 12 states, the review loop capped at 3 send-backs, `needs_human` with a reason and checked release targets.
- The database: 18 tables, applied to both real Postgres and the embedded database. State changes go through one function and a trigger rejects any other write.
- The demo brand "Tech in 24" (English, `approve_all`) with styles "News in 24 hours" and "Explainer with charts".
- The compose stack: Postgres 17 with pgvector, MinIO, Temporal dev server with its UI.
- `pnpm check`: lint, typecheck and tests, with no Docker and no keys.

## What is faked

Nothing yet. Voice, stock footage, image generation, embeddings, platform adapters and agents will each have an offline implementation so the pipeline runs with no paid keys.

## Decisions

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-21 | TypeScript 6.0, not 7.x | typescript-eslint 8.76 supports TypeScript below 6.1 only |
| 2026-12-21 | Develop on Node 26, target Node 22 and up | Node 26 is what this machine has. `engines` and `.nvmrc` say 22. Not yet run on Node 22. |
| 2026-12-21 | Packages export TypeScript source and run through `tsx`; no build step | One language server view, no stale build output between packages |
| 2026-12-21 | Tests use embedded PGlite with pgvector; `pnpm test:pg` runs the same tests on real Postgres | `pnpm check` needs no Docker, and the second run proves the two drivers agree |
| 2026-12-21 | Installed Colima, the Docker CLI and Compose with Homebrew | The machine had no container runtime and the stack must run from docker-compose. Start it after a reboot with `colima start`. |
| 2026-12-21 | MinIO runs from Chainguard's image `cgr.dev/chainguard/minio` | MinIO's own images are gone from Docker Hub and Quay |
| 2026-12-21 | Temporal runs as its single-binary dev server with a volume for its state | One container, UI included, and timers survive a restart. It runs as root because the image's user cannot write to a new volume. |
| 2026-12-21 | Orchestration is written once and bound to either Temporal or an in-process runner | The review loop and send-back rules must not exist twice |
| 2026-12-21 | `needs_human` remembers the state it was held from and a hold reason | One state covers every case where the operator must act, and release targets can be checked |
| 2026-12-21 | A Postgres trigger rejects any change to `videos.state` made outside the state writer | The rule "no code outside it may change a video's state" holds even for raw SQL |
| 2026-12-21 | Autonomy modes: `approve_all` gates the topic and the final video; `approve_flagged` gates only videos with any review score under 4 on any attempt; `automatic` gates neither | Sensitive topics, exhausted review loops and an unavailable reviewer go to `needs_human` in every mode |
| 2026-12-21 | An operator rejection ends a video in `failed` with the reason kept | The brief fixes the 12 states, and none of them is "rejected" |
| 2026-12-21 | A video is `published` once every one of its publications has settled and at least one is confirmed public | A paused Instagram account holds its publication, not the YouTube one |
| 2026-12-21 | The operator may approve a held video only when a completed review is there to read: after a pass on `approve_all`, an exhausted review loop, an unsure reviewer or a sensitive topic. Never after an unavailable reviewer. | Rule 5 says fail closed. An unsure reviewer still leaves scores for the operator to judge; an unavailable one leaves nothing. Say so if you want unsure treated like unavailable. |
| 2026-12-21 | The gate is `pnpm check`, not `pnpm check` | pnpm 12 has its own `ci` command (a clean install), which shadows a script of that name |
| 2026-12-21 | Three models, three jobs: Astra 6.3 builds backend packages, Opus 5.5 builds agent, render and UI code, and Gemini Helium (Antigravity CLI, high or xhigh) verifies tests and cases after each merge | The verifier should not be the model that wrote the code or the tests |
| 2026-12-21 | Commits go straight to `main` | The repo was empty and has no remote; a long-lived branch would leave `main` unborn |

## Needs Pranav

Nothing blocks the build. These are needed before real publishing:

- [ ] Google Cloud project with YouTube Data API v3, an OAuth client in production mode, and the API compliance audit request
- [ ] Meta app, and the pilot Instagram account switched to a professional account
- [ ] `ANTHROPIC_API_KEY` for live agent runs (fixtures need none)
- [ ] Brand choices: the real pilot brand's niche, voice and slots; which two brands follow
- [ ] The tracked YouTube channels and Instagram accounts for research. The demo brand lists fixture ids.
- [ ] Voice provider and key, if not the offline voice
