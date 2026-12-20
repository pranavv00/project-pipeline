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
pnpm ci            # lint, typecheck, test. Needs no Docker and no keys.

pnpm stack:up      # Postgres, MinIO, Temporal. Waits until healthy.
cp .env.example .env
pnpm db:migrate    # applies migrations, seeds the demo brand
pnpm test:pg       # the same tests against real Postgres
pnpm stack:down
```

What you should see after M0: `pnpm ci` ends with `== ci passed` and 53 tests. `pnpm db:migrate` logs `database ready` with `"applied":["0001_init.sql"]` the first time and `"applied":[]` after that. Temporal's UI is at http://localhost:8233 and the MinIO console at http://localhost:9001 (user `studio`, password `studio-local-secret`).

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
| Sensitive topics always go to needs_human | | |
| Preflight of codec, duration, size, aspect ratio per platform | | |
| Devanagari fonts bundled; pronunciation dictionary; numbers in words (lakh, crore) | | |
| Account health check every 6 hours | | |
| Kill switch; autonomy mode per brand; new brands start on approve_all | `packages/db/test/schema.test.ts` (new brand defaults to approve_all) | Part |
| Secrets only in .env and the vault; logs redact tokens | `packages/core/test/config-log.test.ts` (redaction; PUBLISH_MODE goes live only on the exact word) | Part |
| No code outside the state machine changes a video's state | `packages/db/test/state-writer-only.test.ts` (source scan), `video-state.test.ts` (database trigger) | Done |
| At most 3 send-backs, then needs_human | `packages/core/test/video-state.test.ts` | Done |
| A lesson needs at least 10 videos of evidence | `packages/db/test/schema.test.ts` (check constraint) | Part |

### Who builds what

Three builders work on this repo. The lead (Claude Fable 5.2) writes the shared contracts and merges everything. Two kinds of worker take whole packages, never more than three at once.

| Worker | Takes | Why |
| --- | --- | --- |
| Astra 6.3 (Codex CLI, medium) | Spec-heavy, test-driven backend: research sources and scoring, voice and FFmpeg tooling, publisher, scheduler, Temporal workflows, robustness tests | Its reported edge is on terminal-driven tasks with a pass or fail check |
| Opus 5.5 (medium) | Claude Agent SDK code and prompts, Remotion components, dashboard UI | It knows the Agent SDK and has the docs skill; visual and prose judgment |
| Each reviews the other's milestone | | A second opinion should come from a different model family |

## What works

- The video state machine: 12 states, the review loop capped at 3 send-backs, `needs_human` with a reason and checked release targets.
- The database: 18 tables, applied to both real Postgres and the embedded database. State changes go through one function and a trigger rejects any other write.
- The demo brand "Tech in 24" (English, `approve_all`) with styles "News in 24 hours" and "Explainer with charts".
- The compose stack: Postgres 17 with pgvector, MinIO, Temporal dev server with its UI.
- `pnpm ci`: lint, typecheck and 53 tests, with no Docker and no keys.

## What is faked

Nothing yet. Voice, stock footage, image generation, embeddings, platform adapters and agents will each have an offline implementation so the pipeline runs with no paid keys.

## Decisions

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-21 | TypeScript 6.0, not 7.x | typescript-eslint 8.76 supports TypeScript below 6.1 only |
| 2026-12-21 | Develop on Node 26, target Node 22 and up | Node 26 is what this machine has. `engines` and `.nvmrc` say 22. Not yet run on Node 22. |
| 2026-12-21 | Packages export TypeScript source and run through `tsx`; no build step | One language server view, no stale build output between packages |
| 2026-12-21 | Tests use embedded PGlite with pgvector; `pnpm test:pg` runs the same tests on real Postgres | `pnpm ci` needs no Docker, and the second run proves the two drivers agree |
| 2026-12-21 | Installed Colima, the Docker CLI and Compose with Homebrew | The machine had no container runtime and the stack must run from docker-compose. Start it after a reboot with `colima start`. |
| 2026-12-21 | MinIO runs from Chainguard's image `cgr.dev/chainguard/minio` | MinIO's own images are gone from Docker Hub and Quay |
| 2026-12-21 | Temporal runs as its single-binary dev server with a volume for its state | One container, UI included, and timers survive a restart. It runs as root because the image's user cannot write to a new volume. |
| 2026-12-21 | Orchestration is written once and bound to either Temporal or an in-process runner | The review loop and send-back rules must not exist twice |
| 2026-12-21 | `needs_human` remembers the state it was held from and a hold reason | One state covers every case where the operator must act, and release targets can be checked |
| 2026-12-21 | A Postgres trigger rejects any change to `videos.state` made outside the state writer | The rule "no code outside it may change a video's state" holds even for raw SQL |
| 2026-12-21 | Autonomy modes: `approve_all` gates the topic and the final video; `approve_flagged` gates only videos with any review score under 4 on any attempt; `automatic` gates neither | Sensitive topics, exhausted review loops and an unavailable reviewer go to `needs_human` in every mode |
| 2026-12-21 | An operator rejection ends a video in `failed` with the reason kept | The brief fixes the 12 states, and none of them is "rejected" |
| 2026-12-21 | A video is `published` once every one of its publications has settled and at least one is confirmed public | A paused Instagram account holds its publication, not the YouTube one |
| 2026-12-21 | Commits go straight to `main` | The repo was empty and has no remote; a long-lived branch would leave `main` unborn |

## Needs Pranav

Nothing blocks the build. These are needed before real publishing:

- [ ] Google Cloud project with YouTube Data API v3, an OAuth client in production mode, and the API compliance audit request
- [ ] Meta app, and the pilot Instagram account switched to a professional account
- [ ] `ANTHROPIC_API_KEY` for live agent runs (fixtures need none)
- [ ] Brand choices: the real pilot brand's niche, voice and slots; which two brands follow
- [ ] The tracked YouTube channels and Instagram accounts for research. The demo brand lists fixture ids.
- [ ] Voice provider and key, if not the offline voice
