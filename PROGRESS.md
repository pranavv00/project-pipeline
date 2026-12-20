# Studio: progress log

Studio is an agent-run video studio. For each brand (one YouTube channel paired with one Instagram account) it researches rising topics, writes an original script, renders a video, packages it, reviews it with an independent agent, schedules it, publishes it through official APIs, then measures results and learns.

The spec is `docs/BRIEF.md` (the operator's brief, which wins) and `docs/design.pdf` (the system design).

**Status:** M0 and M1 done. M2 to M6 are being built in parallel; their parts are listed below. Started 2026-12-21.

## Milestones

- [x] **M0 Scaffold.** Monorepo, docker-compose, migrations, state machine with tests, CI script.
- [x] **M1 Research.** Scout, analyst, editor-in-chief, topic memory. `pnpm studio research --brand demo` prints approved topics with briefs from recorded fixtures.
  - [ ] Recorded agent answers for the real demo slate, so the printed briefs are not the generic fallback (in progress)
- [ ] **M2 Production.** Writer, scene planner, 15 Remotion components, voice, render, vision check.
  - [x] 15 Remotion components, two brands' tokens, bundled fonts with Devanagari coverage, captions (`packages/render`)
  - [x] Speech text, voice with word timings, music, loudness, preflight (`packages/media`)
  - [x] Writer, scene planner, frame check (`packages/agents`)
  - [ ] Render driver and `pnpm studio produce` ending in a finished MP4 (in progress)
- [ ] **M3 Packaging and review.** Packager, thumbnails, reviewer loop.
  - [x] The review gate in the state machine and database, bound to one package
  - [ ] Packager, thumbnails, reviewer, review loop, `pnpm studio review-demo` (in progress)
- [ ] **M4 Publishing.** Vault, fake and live adapters, scheduler, quota ledger, every robustness test.
  - [x] Publisher package: vault, adapters, quota ledger, scheduler, publish service, health check. Its own 14-day simulation shows zero missed and zero double posts.
  - [x] Research bound to Temporal: one workflow per brand per day
  - [ ] Publishing through the workflows, operator commands, `pnpm studio simulate` (in progress)
- [ ] **M5 Dashboard.** Today, Autopilot, Brain, Styles, Controller, Accounts, all on real data (in progress).
- [ ] **M6 Learning.** Performance analyst, lessons, weekly report (in progress).

## How to run

```bash
pnpm install
pnpm check                           # lint, typecheck, test. No Docker, no keys, no network.
pnpm studio research --brand demo    # M1: today's topics with briefs, fully offline

pnpm stack:up                        # Postgres, MinIO, Temporal. Waits until healthy.
cp .env.example .env                 # points the commands at the stack
pnpm db:migrate                      # applies migrations, seeds the demo brand
pnpm test:stack                      # the same tests against real Postgres and MinIO
pnpm test:render                     # renders 60 stills and a short video (downloads a headless browser once)
pnpm test:temporal                   # Temporal integration tests (downloads a test server once)
pnpm worker                          # the Temporal worker
pnpm stack:down
```

After a reboot, start the container runtime first with `colima start`.

What you should see:

- `pnpm check` ends with `== ci passed`.
- `pnpm studio research --brand demo` reads 46 items from 6 sources, then lists 5 topics the editor-in-chief approved, each with its angle, signals and format brief, and 5 it rejected with reasons. The demo brand is on `approve_all`, so the 5 are held for you. Run it again the same day and it says the day's research already ran and changes nothing.
- With `.env` in place the commands use the compose Postgres. Without it they use an embedded database under `.studio/`.
- Temporal's UI is at http://localhost:8233 and the MinIO console at http://localhost:9001 (user `studio`, password `studio-local-secret`).

## Work in flight, and how to continue it

Five Astra 6.3 workers are finishing M2 to M6, each in its own git worktree beside the repo, on its own branch. Their work is **not merged and not committed**: the workers cannot commit from their sandbox. Each brief is in `docs/briefs/`.

| Branch | Worktree | Brief | Builds |
| --- | --- | --- | --- |
| `wt/w1-production` | `../piepline-wt/w1-production` | `docs/briefs/w1-production.md` | M2: render driver, production orchestration, `pnpm studio produce` |
| `wt/w2-review` | `../piepline-wt/w2-review` | `docs/briefs/w2-review.md` | M3: packager, thumbnails, reviewer, review loop, `pnpm studio review-demo` |
| `wt/w3-publishing` | `../piepline-wt/w3-publishing` | `docs/briefs/w3-publishing.md` | M4: publishing through the workflows, operator commands, `pnpm studio simulate` |
| `wt/w4-dashboard` | `../piepline-wt/w4-dashboard` | `docs/briefs/w4-dashboard.md` | M5: the six dashboard screens |
| `wt/w5-learning` | `../piepline-wt/w5-learning` | `docs/briefs/w5-learning.md` | M6: metrics, lessons, weekly report |

To land one of them, from the repo root:

1. In its worktree run `pnpm install && pnpm check`. Do not trust the worker's own report; run it.
2. Commit there: `git add -A && git commit`.
3. Back in the repo: `git merge --no-ff <branch>`, resolve conflicts (they will be in `index.ts` export lists, `apps/cli/src/commands/index.ts`, `package.json` scripts and `pnpm-lock.yaml`; keep both sides, then `pnpm install`), and run `pnpm check`, `pnpm test:stack`, `pnpm test:render`, `pnpm test:temporal`.
4. Raise it as a pull request without rewriting a commit: `scripts/land-pr.sh <branch> <branch-head-sha> <merge-commit-sha> "<title>" <body-file>`. It pushes the branch, opens the PR, fast-forwards `main` to the merge commit and waits for GitHub to mark the PR merged. `docs/briefs/pull-request-writer.md` is the brief the Gemini Helium subagents use to write the title and body from the diff.

To restart a worker that stopped (prompt on stdin, run inside its worktree):

```bash
codex exec -m gpt-6.3-astra -c model_reasoning_effort=medium -c approval_policy=never \
  -s workspace-write -c sandbox_workspace_write.network_access=true - < docs/briefs/<name>.md
```

Once all five are in, three things remain before the end-to-end flow is real:

- One per-video workflow that chains production, review, publishing and measuring, and a `pnpm studio run-day --brand demo` command that takes a brand from research to a dry-run post.
- A third Gemini Helium verification pass over M2 to M6 (`agy -p "$(cat brief)" --model gemini-helium-high --mode auto --sandbox`), then fixing what it finds. The first two passes found real holes each time.
- The robustness table below filled in for every row, and the dashboard's eight UI qualities written up.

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

- **State machine and review gate.** 12 states, send-backs capped at 3, `needs_human` with a reason. A video reaches `reviewed` only with a review stored for its current package, and scheduling needs the cleared package to still be the newest. A trigger rejects any state change made outside the state writer.
- **Research (M1).** Six sources behind a circuit breaker, scoring by outlier, velocity, fit and novelty, a record of every poll, a topic lock two brands cannot both take, the analyst's brief (retried if it copies wording), and the editor-in-chief with banned-topic, sensitive-topic and daily-cap rules enforced in code. Once per brand per day, in-process or on Temporal.
- **Agent runner.** One way to call any agent: a zod schema, three attempts, a budget per video and per brand-day that holds under concurrency, every attempt logged with secrets redacted, tools limited to none or read-only web.
- **Picture, sound and words (parts of M2).** 15 Remotion components that keep text inside the Shorts and Reels safe area in both aspect ratios; captions with highlighted numbers; numbers read in words in English, Hindi and Hinglish with lakh and crore; a voice with a timing per word; loudness to -14 LUFS; preflight per platform.
- **Publisher (part of M4).** Encrypted token vault, fake and live adapters, quota ledger, scheduler, idempotent publish service, account health. `dry_run` cannot construct a live adapter.
- **Storage.** S3 (MinIO) and local disk behind one interface.
- **Verification.** Gemini Helium has attacked the code twice and its 151 adversarial tests are in the suite. `pnpm check` runs about 700 tests in under 30 seconds.

## What is faked

Each of these has an offline implementation so the pipeline runs with no paid keys, and a live one behind the same interface that has **not** been run against the real service:

| Part | Offline | Live (unverified) |
| --- | --- | --- |
| Agents | Recorded answers, with deterministic rules as a fallback | Claude Agent SDK; typechecks against 0.3.353, never called |
| Research sources | Recorded HTTP responses. Hacker News and two RSS feeds are real recordings; YouTube, Reddit and Instagram are synthetic in the documented shape | YouTube Data API, Reddit, Hacker News, RSS |
| Embeddings | Deterministic lexical vectors | Voyage |
| Voice | Tones with word timings (`FakeVoice`); macOS `say` | ElevenLabs |
| Music | Synthesised in-house with FFmpeg | none; no third-party audio by rule |
| Platforms | Fake YouTube and Instagram that keep what was posted and can be scripted to fail | YouTube Data API v3, Instagram content publishing |
| Storage | Local disk | S3; verified against MinIO |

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
| 2026-12-21 | Every unit of work lands on GitHub as a pull request: branch, description written by Gemini Helium from the diff, then `main` fast-forwarded to the merge | Asked for by the operator. The first 13 units had gone straight to `main`, so `main` was rewound once and replayed with the same commits. |
| 2026-12-21 | The review gate depends on a stored review for the current package, not on the hold reason; scheduling needs the cleared package to still be the newest | Two verification passes showed a label can be re-applied and a package swapped after review |
| 2026-12-21 | A blank idempotency key is an error | Deduping on it would make every call with a broken key collide and drop real events |
| 2026-12-21 | The agent budget lock is held through the attempt, so calls charged to one brand or one video run one at a time | The simplest way to make ten concurrent calls respect a budget with room for one. Revisit with reserve-and-settle if throughput matters. |
| 2026-12-21 | Research runs once per brand per day; a second run returns the first result | The same rule the Temporal workflow id gives, for the in-process runner |
| 2026-12-21 | `packages/storage` and `packages/media` are packages of their own, and the CLI is `apps/cli` | The renderer, the publisher and the dashboard all need storage; speech and FFmpeg tooling are not Remotion code |
| 2026-12-21 | X, LinkedIn and Google become research sources, Instagram research widens to hashtags, and the best short videos found are watched (frames and transcript read, a format card kept, the rest deleted) | Asked for by the operator, to match the reference reel. Official and licensed interfaces only, so no account of ours can be banned for it. This reverses "Not taken, on purpose" for X and LinkedIn above. |
| 2026-12-21 | Research may use open-source collectors where no official interface does the job; workers prefer a proven open-source library to hand-written code | Asked for by the operator: the product is for our own use. Each project is read for safety and its licence checked before it is used, pinned, and run isolated. A collector never uses the account, session or cookies of a channel we publish from. Publishing stays on official APIs only. This narrows rule 2 of the brief to publishing. |
| 2026-12-21 | The system works toward views it cannot promise: a results screen with views per hour and outlier multiples, posting times chosen from results, and title and cover tests | Asked for by the operator. Nothing in the product states or implies a guaranteed number. |
| 2026-12-21 | When Claude usage ran low, building moved almost entirely to Astra 6.3 workers run side by side | Asked for by the operator |

## Needs Pranav

Nothing blocks the build. These are needed before real publishing, or are decisions only you can make:

- [ ] Google Cloud project with YouTube Data API v3, an OAuth client in production mode, and the API compliance audit request
- [ ] Meta app with Facebook Login, and the pilot Instagram account switched to a professional account
- [ ] `ANTHROPIC_API_KEY`, and one cheap live agent call to prove the live runner (it has never run)
- [ ] `YOUTUBE_API_KEY` and Reddit app credentials for live research; the tracked channels and Instagram accounts (the demo brand lists fixture ids)
- [ ] Brand choices: the real pilot brand's niche, voice and slots; which two brands follow
- [ ] Voice provider and key, if not the offline voice
- [ ] `VAULT_KEY` (`openssl rand -base64 32`) before connecting any account
- [ ] Decide: should an unsure reviewer be approvable by you (now: yes, the scores are there to read) or treated like an unavailable one (no)?
- [ ] Decide: keep the `Co-Authored-By` trailer on commits? It is on every commit so far.

