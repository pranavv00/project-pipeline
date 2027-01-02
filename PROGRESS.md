# Studio: progress log

Studio is an agent-run video studio. For each brand (one YouTube channel paired with one Instagram account) it researches rising topics, writes an original script, renders a video, packages it, reviews it with an independent agent, schedules it, publishes it through official APIs, then measures results and learns.

The spec is `docs/BRIEF.md` (the operator's brief, which wins) and `docs/design.pdf` (the system design).

**Status (2027-01-02):** every milestone is met offline, and nothing has been published to a live service. Pull requests 1 to 133 are merged and none is open. On this day the full suite had 3,859 tests in 193 files and the render suite 1,823 in 18, with no expected failures. Run in parallel parts on a busy computer, six long tests of the first hit their time limits, and each passed when run alone. The 14-day simulation still shows zero missed and zero doubled posts, with and without faults. The full demo day (`pnpm studio run-day --brand demo --approve-held`) was last recorded on 2026-12-21.

Since 2026-12-21 Studio has gained footage editing, podcasts, films, agent providers, a desktop shell and workspaces in the database. Each has an entry below. On 2026-12-29 five pull requests landed:

- **The clip editor in the app** (PR #119).
- **Pipeline rules** (PR #120). A sensitive topic you release is made. A clip that another brand has is refused. Your note reaches the agents as an instruction. Sensitive words that appear only on screen hold the video. The review records the model that really gave it.
- **Dashboard fixes** (PR #121). Today says when a decision waits for the worker, a booked post can be moved, and errors are in plain words.
- **Scene reuse** (PR #122). A repair of a short draws only the scenes that changed.
- **Review follow-ups** (PR #123). A return straight to the render draws every scene again.

Later the same day three more landed:

- **Fix the words** on Your clip, and set up the speech model from the app (PR #125).
- **Shorts**: one long recording becomes several finished shorts, from the Shorts screen or `pnpm studio shorts` (PR #126).
- **Keep what you have** (PR #127). A remake or a new run that fails leaves the earlier film or shorts in place.

The last three of the day:

- **The editors in the desktop app** (PR #128). Your clip, Shorts and Podcast run in the packaged app with its own FFmpeg and speech program. The first run downloads only the speech model.
- **Fix one short** (PR #129). Correct its words or move its start and end, and only that short is made again.
- **What the review and the first Hindi recording found** (PR #130). A film says when it lacks words you fixed, a move keeps your corrections or names the ones it could not place, and a still speaker no longer fails the check on a short.

On 2027-01-02 the dashboard and research were attacked on this computer, as a person, another program or a hostile feed would, and three pull requests fixed what broke:

- **The dashboard** (PR #131). It asks for a session even without a passphrase: a run from source prints a one-time sign-in link. One edit runs at a time across Your clip, Shorts and Podcast, the others wait. A damaged note shows as one damaged recording, not a broken screen. Word corrections with control characters are refused.
- **Research and packaging** (PR #132). A feed answer stops at 4 MB. Redaction takes time in proportion to the text. Feed text loses control characters. Published copy with links, web addresses, @mentions or angle brackets is refused in code, and tags keep to YouTube's limits.
- **Plain messages** (PR #133). Each refusal is a whole sentence, and a clip heard as one word again and again says to choose the language.

## Milestones

The "done when" results below for M0 to M6 were run by the worker that wrote the owner's manual, at commit `4709099`. Research and the simulation were run again on 2026-12-29.

- [x] **M0 Scaffold.**
- [x] **M1 Research.** `pnpm studio research --brand demo` reads 57 recorded items from 11 sources, approves 4 topics and rejects 6, each with a brief, from recordings with no fallback.
- [x] **M2 Production.** `pnpm studio produce --brand demo --video <id>` turns an approved, recorded topic into two real MP4 files (1080x1920 and 1920x1080, H.264 and AAC) with burned-in captions and a script about the topic. Offline, a topic with no recorded script stops with "No script could be written offline for this topic"; it no longer renders a generic template.
- [x] **M3 Packaging and review.** `pnpm studio review-demo` blocks a planted wrong figure and passes the corrected script.
- [x] **M4 Publishing.** `pnpm studio simulate --days 14` shows zero missed and zero doubled posts, clean and with faults, on fake platforms. `docs/ROBUSTNESS.md` maps each robustness requirement to its test. No expected-failure test is left.
- [x] **M5 Dashboard.** Ten screens on the real local database: Today, Autopilot, Results, Your clip, Shorts, Podcast, Brain, Styles, Controller and Accounts. Rebuilt on 2026-12-21 around what needs the operator (PR #53) and simplified on 2026-12-22 (PR #94). Screenshots are in `apps/dashboard/docs/screens/`.
- [x] **M6 Learning.** Metrics at 24 hours, 72 hours and 7 days, lessons with at least 10 videos of evidence, `pnpm studio report`.
- [x] **End to end on a real topic.** `pnpm studio run-day --brand demo --approve-held` takes the four demo topics from research to `measured`, each with a confirmed dry-run post on YouTube and Instagram (PR #58). The lead ran it on a fresh database: 2266 s, exit 0, `Inbox empty`.
- [x] **Known problems 4, 6, 7, 8 and 9** from the manual: a second process on the embedded database is refused, dry runs stay out of the git tree, `pnpm studio brand` adds and edits brands, `.env.example` matches the code, alerts are delivered, and the worker starts each brand's day on a schedule (PRs #46 and #47). The data behind the Results screen came with PR #48 and the screen with PR #67.
- [x] **Known problem 3**, renders failing under load: fixed with a ten-line patch to the pinned `@remotion/renderer` 4.0.550 and a test that runs two renders at once (PR #55). The patch must be revisited on any upgrade.
- [x] **Defects found by review** on the send path, the review gate, agent prompts and notes (PRs #50 to #52). On the merged tree: 975 tests pass with 3 expected failures, the Temporal suite passes, and the 14-day simulation shows zero missed and zero doubled posts with and without faults.
- [x] **Review findings**: dashboard access control (PR #57) and the publisher boundary (PR #59), each reviewed again by an independent Opus 5.5 reviewer and fixed before merging.
- [x] **Package boundaries and settings** (PR #60): no package imports another's internals, the CLI and worker honour `STUDIO_EMBEDDED_DIR` and `STUDIO_OBJECT_DIR` like the dashboard, and the render-resume test no longer depends on machine load.
- [x] **Two defects found by running the product**: a good video that failed the frame check on a busy machine (PR #62), and a stage that failed without naming the service that was down (PR #63).
- [x] **Footage mode**: editing the operator's own filmed clips in ten looks, with `pnpm studio edit` for a brand (PR #74) and from the app (PR #119). See "Footage mode" below.
- [x] **Agent providers** (PR #80): each role runs on the Claude Agent SDK, a signed-in CLI or an OpenAI-compatible API, set with `pnpm studio providers`. The reviewer is refused if its model family is the writer's or the packager's.
- [x] **Live source reading in review** (PRs #99 and #110): with live agents, the reviewer reads cited web pages and quotes are checked against them. PDFs are not read.
- [x] **Films** (PRs #86, #92, #93, #96, #101, #106 and #111): `pnpm studio film` researches, writes and renders a film in chapters. It runs only from the command line and needs live agents.
- [x] **Podcasts** (PRs #109 and #115): one wide recording of two people is cut so the picture follows whoever talks, from the Podcast screen or `pnpm studio podcast`. The edit does not go through review or publishing.
- [x] **A change asked for in your own words** (PRs #105 and #116): a held video can be sent back with a note, from Today or with `release --note`.
- [x] **Desktop shell** (`mu10`, PR #77): an Electron app that starts the dashboard, the worker and the database. Publishing stays in dry run there. The clip, shorts and podcast editors came with PR #128 and were run in the packaged app on Apple Silicon only. The build is unsigned.
- [ ] **Multi-user Studio**: the workspaces and row-level security are in (`mu1`, PR #79). The rest is under "Not built yet".

## Not built yet

Checked against the code on 2026-12-29. The first three have briefs.

- **The other multi-user units**, `docs/briefs/mu2-scoped-jobs.md` to `mu9-data-rights.md` and `mu11-hosted-deploy.md`: jobs scoped to a workspace, sign-in for users, a key per workspace, provider rules for the hosted app, files per workspace, capacity and billing, publishing for creators, data export and deletion, and the hosted deployment. None of them has code.
- **The token-efficiency evals** (`te1`). `pnpm studio usage` and prompt-cache counts exist (PR #98). There is no `packages/agents/evals/`, so by default every role still runs on the same model.
- **The film remake proof** (`lf12`), which compares a remade documentary opening with the example. It has no code.
- **Taking a booked post off the schedule in the dashboard.** The publisher can pull a video, but no screen or command calls it, and the worker would book a reviewed video again within a minute.
- **Editing one short.** You can correct the words of a finished short and move its start and end by whole sentences, and only that short is made again. You cannot cut inside a sentence. A Hindi recording with a computer voice gave three shorts of three. No recording of a real person and none near the three-hour limit has been put through Shorts yet.
- **A safety review of the editors and the desktop app.** Those two parts of the 2027-01-02 review could not run: the tool's safety filter stopped them. Odd recordings (empty, a picture, sound only, no sound, silence, too short, cut in half) were tried and each got a clear refusal.
- **Gaps that matter once Studio is hosted.** Brand notes are kept by brand slug, so two workspaces with the same slug would read each other's notes. `research_windows` and the YouTube quota ledger are shared between workspaces. The app role is entered with `SET ROLE` from the owner, so SQL run in a session could leave it.
- **Prompts on the command line.** The `agy` and `opencode` providers get the prompt as an argument, which another user on the computer can read with `ps`; `claude` gets the system prompt that way.
- **Storing the Instagram permalink.** The adapter reads it to confirm a post and then drops it, so the dashboard cannot link to an Instagram post. A YouTube link is built from the post's ID.

## How to run

```bash
pnpm install
pnpm check                           # lint, typecheck, test. No Docker, no keys, no network.
pnpm studio research --brand demo    # M1: today's topics with briefs, fully offline

pnpm stack:up                        # Postgres, MinIO, Temporal. Waits until healthy.
cp .env.example .env                 # points the commands at the stack
pnpm db:migrate                      # applies migrations, seeds the demo brand
pnpm test:stack                      # the same tests against real Postgres and MinIO
pnpm test:render                     # layout, component, look and film tests, and real renders in a browser
pnpm test:temporal                   # Temporal integration tests (downloads a test server once)
pnpm worker                          # the Temporal worker
pnpm stack:down
```

After a reboot, start the container runtime first with `colima start`.

What you should see:

- `pnpm check` ends with `== ci passed`.
- `pnpm studio research --brand demo` reads 57 items from 11 sources, then lists 4 topics the editor-in-chief approved, each with its angle, signals and format brief, and 6 it rejected with reasons. The demo brand is on `approve_all`, so the 4 are held for you. Run it again the same day and it says the day's research already ran and changes nothing.
- With `.env` in place the commands use the compose Postgres. Without it they use an embedded database under `.studio/`.
- Temporal's UI is at http://localhost:8233 and the MinIO console at http://localhost:9001 (user `studio`, password `studio-local-secret`).

## Work in flight, and how to continue it

`scripts/status.sh` prints every worker, whether it is merged, how much it has changed and where its folder is. Each worker has its own git worktree in `../piepline-wt/<name>` on branch `wt/<name>`, a brief in `docs/briefs/<name>.md`, and, once finished, a report in `docs/reports/<name>.md`. Workers never commit; their work sits uncommitted until the lead has checked it. A worktree is removed once its work is merged.

No worker is running as of 2026-12-29, and no pull request is open. Some worktrees of merged work are still on disk.

To run a worker: `scripts/worker.sh <name>` (Astra 6.3 medium through Codex), `scripts/worker.sh <name> sol` (GPT-6.2-Sol high through Codex) or `scripts/worker.sh <name> helium` (Gemini Helium extra high through agy). It creates the worktree, continues unfinished work if it finds any, and saves the report to `.studio/runs/<name>.report.md`.

To land one:

1. In its worktree run `pnpm install && pnpm check`. Do not trust the worker's own report; run it.
2. Commit there: `git add -A && git commit`, with the report copied to `docs/reports/<name>.md`.
3. Merge with `git merge --no-ff wt/<name>`, resolve conflicts (usually export lists, `apps/cli/src/commands/index.ts`, `package.json` scripts and `pnpm-lock.yaml`; keep both sides, then `pnpm install`), and run `pnpm check`, plus `pnpm test:stack`, `pnpm test:render` and `pnpm test:temporal` where the change touches them. When something else is reading the main checkout, merge in a temporary worktree and fast-forward `main` afterwards.
4. Raise it as a pull request without rewriting a commit: `scripts/pr-unit.sh` builds the folder a Gemini Helium subagent writes the title and body from (`docs/briefs/pull-request-writer.md`), and `scripts/land-pr.sh <branch> <head-sha> <merge-sha> "<title>" <body-file>` pushes the branch, opens the PR, fast-forwards `main` and waits for GitHub to mark it merged.
5. Remove the worktree and delete the branch. Before removing it, copy out anything under its ignored `.studio/` folder that someone will want to look at (rendered videos, proof images): `git worktree remove` deletes ignored files too, and on 2026-12-21 it took the four videos of the end-to-end proof run with it. Gemini Helium cannot do this step: its sandbox refuses writes under `.git/`.

## Review findings

Three independent passes read or tested everything on `main` on 2026-12-21: a third verification pass by Gemini Helium (`docs/reports/verify-m3.md`), and two reviews by Opus 5.5, one for bugs and security (`docs/audits/thermo-bugs-security.md`) and one for code quality (`docs/audits/thermo-code-quality.md`). None of them found a path by which a dry run reaches a real upload, a token reaches an agent or a log, or one video reaches two channels.

| Finding | Source | Where it is fixed |
| --- | --- | --- |
| A YouTube post sent after its slot is lost for good | Bug review 1 | Fixed, PR #52. The reviewer was wrong that YouTube rejects a past time; the stuck states were real |
| The kill switch, a rejection or a pause cannot stop a YouTube post uploaded in the 30 minutes before its slot | Bug review 2 | Fixed, PR #52 |
| A review made in dry run clears a live post after the mode is switched | Bug review 3 | Fixed, PR #51 |
| The dashboard has no authentication beyond listening on 127.0.0.1 | Bug review 4 | Fixed, PR #57, after a second review that got through the first version twice |
| One transient error in the health check disconnects a live account | Bug review 5 | Fixed, PR #52 |
| A quota or authorization error after a send began can send twice | Bug review 6 | Fixed, PR #52 |
| The vault is built outside the publisher package in two places | Bug review 7, quality 2 | Fixed, PR #59 |
| Web-derived text reaches the editor's prompt outside the data block | Bug review 8 | Fixed, PR #50; the watching agent's prompt is fixed with the collectors |
| `reviews` can be rewritten by a plain `UPDATE` | Bug review 9 | Fixed, PR #51 |
| A long YouTube upload can never finish | Bug review 10 | Fixed, PR #52 |
| A cover swapped in storage after review is uploaded unchecked | Verification 1 | Fixed, PR #52 |
| The operator can approve over a stored `needs_human` verdict | Verification 2 | Fixed, PR #51 |
| Token-shaped text in a topic is written unredacted to the notes | Verification 3 | Fixed, PR #50 |
| Another brand's media digest can be attached to a publication by SQL | Verification 4 | Fixed, PR #51 |
| The packager does not validate tags and hashtags | Verification 5 | Fixed, PR #50 |
| A title or cover test can show text the reviewer never saw | Lead, reading PR #48 | Fixed, PR #51. Title tests are refused for now, because the reviewer is shown only the winning title |
| Tests that stay green when the code they cover is broken | Verification, section 2 | Tightened in PRs #50 to #52 for the publisher, the gate and the agents |
| When a held publication may resume is decided in five places that have drifted | Quality 1 | Fixed, PR #59 |
| 33 imports reach into another package's `src/` | Quality 3 | Fixed, PR #60 |
| The cross-brand topic lock key is computed by two copies of one function | Quality 4 | Fixed, PR #59 |
| OAuth client settings are parsed in two places | Quality 5 | Fixed, PR #59 |

The five that were pinned in the suite as expected failures now pass and are un-pinned. The fourth verification pass (`docs/reports/verify-m4.md`) pinned more, and the fixes in PRs #78 and #91 closed them. No test is pinned as an expected failure now.

## Footage mode

The operator has a second project, kinoedits (`/Users/apple/Developer/video-studio`): a Python engine that edits a raw talking-head clip into a finished reel, with silence cuts, Hinglish captions, a hook, fourteen kinetic looks, sound design and a quality pass, and 24 skills that describe the craft. On 2026-12-21 they asked for that to be built into Studio properly. Two read-only inventories are in `docs/research/kinoedits-engine-inventory.md` and `docs/research/kinoedits-skills-inventory.md`; the first lists 25 concrete gaps for unattended use.

How it was done:

- The craft comes in; the engine does not. The kit writes HTML for another renderer, fetches scripts from a CDN while rendering, estimates text width by counting characters, and has sounds with no recorded origin. Its looks are ported to Remotion, its rules become checks in code, and the Python stays the reference for behaviour.
- A filmed video is a row in the same state machine and passes the same review gate, schedule and publisher as a generated one.
- Only the operator's own clips, from a local file, declared as theirs. Nothing is fetched from a URL.
- Order: contracts (`k0`), then in parallel clip intake and cutting (`k1`), transcript and Hinglish (`k2`), meaning, hook and plan (`k3`), the reel kit and the first two looks (`k4`), sound (`k5`) and the pipeline with `pnpm studio edit` (`k6`). Eight more looks followed (PRs #82 to #85 and #97), then the app screen (PR #119).
- Still to come: the eight looks that need the speaker cut out, and using the looks on generated videos. `docs/guide/footage.md` has the full list.
- The proof at the end is the operator's own raw clip going through `pnpm studio edit` on this machine. That clip and its frames are never committed.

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
| `packages/agents` | Agent runner over the Claude Agent SDK, signed-in CLIs or OpenAI-compatible APIs, one role per stage, fixture replay for offline runs |
| `packages/media` | Voices, captions timing, music, sound effects, clip cutting and transcription, the podcast editor, FFmpeg checks |
| `packages/render` | Remotion project, 44 components, the ten footage looks, 13 film look packs, design tokens per brand, the render driver |
| `packages/storage` | Object store: local disk or S3 |
| `packages/publisher` | Token vault, YouTube and Instagram adapters (live and fake), quota ledger, scheduler |
| `packages/workflows` | Orchestration, activities, Temporal workflows and worker |
| `apps/cli` | The `pnpm studio` command |
| `apps/dashboard` | Operator UI in Next.js |
| `apps/desktop` | The Electron shell |
| `brain/` | Linked markdown notes per brand, plus `brain/controller/` for shared rules |

### Robustness requirements and where each is tested

This is the plan as first written. `docs/ROBUSTNESS.md` has the current map, with the test behind every row. "Part" meant that some of the row was covered and the rest would land with a later milestone.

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

This was the split on 2026-12-21. Three builders worked on this repo. The lead (Claude Fable 5.2) writes the shared contracts and merges everything. Two kinds of worker take whole packages, never more than three at once.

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
- **Research (M1).** Eleven sources behind a circuit breaker, scoring by outlier, velocity, fit and novelty, a record of every poll, a topic lock two brands cannot both take, the analyst's brief (retried if it copies wording), and the editor-in-chief with banned-topic, sensitive-topic and daily-cap rules enforced in code. Once per brand per day, in-process or on Temporal.
- **Agent runner.** One way to call any agent: a zod schema, three attempts, a budget per video and per brand-day that holds under concurrency, every attempt logged with secrets redacted, tools limited to none or read-only web.
- **Picture, sound and words (M2).** 44 Remotion components that keep text inside the Shorts and Reels safe area in both aspect ratios; captions with highlighted numbers; numbers read in words in English, Hindi and Hinglish with lakh and crore; a voice with a timing per word; loudness to -14 LUFS; preflight per platform.
- **Publisher (M4).** Encrypted token vault, fake and live adapters, quota ledger, scheduler, idempotent publish service, account health. `dry_run` cannot construct a live adapter.
- **Storage.** S3 (MinIO) and local disk behind one interface.
- **Verification.** Four adversarial verification passes are in `docs/reports/verify-m*.md` and their tests are in the suite. `pnpm check` runs 3,713 tests.

## What is faked

Each of these has an offline implementation so the pipeline runs with no paid keys, and a live one behind the same interface that has **not** been run against the real service:

| Part | Offline | Live (unverified) |
| --- | --- | --- |
| Agents | Recorded answers, with deterministic rules as a fallback | The Claude Agent SDK, signed-in CLIs and OpenAI-compatible APIs. A test call passed on the `claude`, `codex` and `agy` CLIs (`docs/reports/pv1-agent-providers.md`). No full pipeline run with live agents is recorded |
| Research sources | Recorded HTTP responses. Hacker News and two RSS feeds are real recordings; the others are synthetic | YouTube Data API, Reddit, Hacker News, RSS, X, Google, LinkedIn, Instagram Business Discovery |
| Embeddings | Deterministic lexical vectors | Voyage |
| Voice | Tones with word timings (`FakeVoice`); macOS `say`; Kokoro, an open-source English voice that runs on this machine | ElevenLabs |
| Music | Synthesised in-house by the score engine | none; no third-party audio by rule |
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
| 2026-12-21 | The operator may approve a held video only when a completed review is there to read: after a pass on `approve_all`, an exhausted review loop, an unsure reviewer or a sensitive topic. Never after an unavailable reviewer. | Rule 5 says fail closed. An unsure reviewer still leaves scores for the operator to judge; an unavailable one leaves nothing. **Replaced the same day by the next row.** |
| 2026-12-21 | The operator may approve a held video only after a passing independent review of the current package. An unsure reviewer, an exhausted review loop and an unavailable reviewer all need another review | PR #51. `releaseTargets` in `packages/core/src/video-state.ts` never offers approval of an unsure review, and the state writer refuses `reviewed` without a stored pass |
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
| 2026-12-21 | A YouTube post is uploaded private and made public in a second step at its slot, after a last check | Bug review 2. Scheduling the publish time on YouTube let a post go out after the kill switch was turned on. Fail closed matters more than exact-time publishing when the worker is down. It needs the wider YouTube grant, so a connected account must reconnect |
| 2026-12-21 | A title or cover test may use only titles and covers in the reviewed package | Otherwise text the independent reviewer never saw could be shown in public |
| 2026-12-21 | A worktree is removed as soon as its work is merged | Asked for by the operator. 26 finished worktrees held 37 GB |
| 2026-12-21 | Title tests are refused until the reviewer is shown every title a test could use | The reviewer sees only the winning title and the three covers, so only cover tests are allowed |
| 2026-12-21 | A tag or hashtag equal to the channel's own name is a label, not a claim | "Tech in 24" holds a number that is in no video. The packager is given the brand's name and lets that one label through, in every mode |
| 2026-12-21 | `run-day` exits non-zero only when a step broke, not when a video is held for the operator to decide | A hold on a sensitive topic or an unsure review is the gate working. A broken step is `stage_failed`, `reviewer_unavailable`, `budget_exceeded` or `publish_unconfirmed` |
| 2026-12-21 | Offline, the writer has no generic fallback script | A video about a topic with no recorded answer stops and says so, instead of shipping a script about nothing. Simulations that need a script must supply one |
| 2026-12-21 | A collector has its own circuit breaker, separate from the official source of the same kind | Otherwise a blocked collector switches the official source off for a day. Found by the security review of the collectors |
| 2026-12-21 | The renderer dependency carries a local patch | Under load Chrome can deliver a page before its extra response headers, and the renderer's network layer then loses the response. Ten lines, tied to `@remotion/renderer` 4.0.550 |
| 2026-12-21 | The dashboard requires an operator session whenever publishing is live | Listening on 127.0.0.1 does not stop a web page the operator visits from acting for them |
| 2026-12-21 | The dashboard needs no passphrase only on a loopback listener, in dry run, on the embedded database | Decided at start-up from the sockets the server really listens on. A header can be forged, and a dashboard on a shared Postgres approves what a live worker publishes |
| 2027-01-02 | Without a passphrase, the dashboard still asks for a session, by a one-time link printed where it was started | Anything on the computer can reach loopback: another user or program could read and delete recordings. The desktop app keeps its own random passphrase and session |
| 2027-01-02 | One edit runs at a time across the three editors | One 11-second clip takes about 2.5 GB; a handful of uploads at once would fill the memory |
| 2026-12-21 | An account or authorization hold checks the project everywhere | The copies of the resume rule disagreed. The send gate already re-held a project mismatch, so the stricter rule is the one in force |
| 2026-12-21 | Earlier vault keys are supplied through `VAULT_PREVIOUS_KEYS` | Key rotation was written but nothing supplied old keys in a real run. Old tokens are read with an earlier key; new ones are always sealed with the active key |
| 2026-12-21 | The kinoedits craft is rebuilt inside Studio's own renderer and checks; the kinoedits engine is not called | Asked for by the operator, who said it is not built for a production system. It renders through a second renderer, fetches scripts from a CDN at render time, estimates text widths, and its models and sounds are unpinned or of unknown origin |
| 2026-12-21 | Footage mode takes only the operator's own clips from a local file, with the declaration stored on the video | Rule 1 of the brief. No clip is fetched from a URL |
| 2026-12-21 | The six looks that need no cutout come first; sound effects are synthesised, not copied from the kit | Eight looks need the speaker cut out from the background, which needs a pinned, licensed model. The kit's sound effects have no recorded source |
| 2026-12-21 | Studio is offered to other creators as both a desktop app and a hosted web app, from the start, on one shared core | Asked for by the operator. The desktop app runs on the creator's machine with their own signed-in CLIs or API keys; the hosted app runs on our servers with users' API keys or ours. Both need user workspaces, per-user secrets and data isolation |
| 2026-12-21 | Agents run through provider instances: any signed-in CLI or any OpenAI-compatible or Anthropic API, routed per role | Asked for by the operator, modelled on T3 Code. The reviewer must run on a different model family from the writer |
| 2026-12-21 | Fewest tokens for the best output: each role is right-sized with an eval before it moves to a cheaper model | Asked for by the operator. Every role ran on the strongest model with the same budget |

## Needs Pranav

Nothing blocks the build. These are needed before real publishing, or are decisions only you can make:

- [ ] Google Cloud project with YouTube Data API v3, an OAuth client in production mode, and the API compliance audit request
- [ ] Meta app with Facebook Login, and the pilot Instagram account switched to a professional account
- [ ] `ANTHROPIC_API_KEY`, and one cheap live agent call to prove the live runner on the Claude Agent SDK. The writer needs it, because it is the only provider kind that can search the web
- [ ] A second agent provider for the reviewer, from a different model family than the writer. Without one, every live review is held as `reviewer_unavailable`. A signed-in Codex CLI is one option: see the example at the end of `.env.example`
- [ ] `YOUTUBE_API_KEY` and Reddit app credentials for live research; the tracked channels and Instagram accounts (the demo brand lists fixture ids)
- [ ] Brand choices: the real pilot brand's niche, voice and slots; which two brands follow
- [ ] Voice provider and key, if not the offline voice
- [ ] `VAULT_KEY` (`openssl rand -base64 32`) before connecting any account
- [ ] Decide: should an unsure reviewer be approvable by you? Now: no. The code refuses it, and you run the review again, send the video back or reject it. Say if you want to be able to sign off an unsure review yourself.
- [ ] Decide: when one account loses authorization and the other platform's post is confirmed, should the video be `published` or held? Now: `published`, with the other post held and an alert. The decision of 2026-12-21 says this. The brief says to hold the video.
- [ ] Look at the dashboard and say what is wrong with it: `pnpm --filter @studio/dashboard dev`, after `pnpm studio demo-world --no-render` for a world to look at.
- [ ] If you run the dashboard against the compose Postgres, set `DASHBOARD_PASSPHRASE` (12 characters or more) in `.env`; it now refuses to start without one there.
- [ ] Say where the sound effects in `video-studio/kit/assets/sfx` came from. Without a source they are not copied; Studio synthesises its own.
- [ ] Watch the four finished demo videos in `.studio/proofs/end-to-end/` (vertical and wide for each) and say what is wrong with them.
- [ ] Look at the Styles screen and say which to keep: the five library styles for generated videos and the ten looks for your own footage, each with a playing sample. The five also have a contact sheet each in `packages/render/docs/styles/<style>/sheet.jpg`.
- [ ] Try two things no test can judge: a podcast from a real two-person recording, and a change asked for in your own words with live agents.
- [ ] The Codex workspace ran out of credits four times on 2026-12-21, each time stopping workers mid-run. Top it up before a long unattended run.
- [ ] The collectors break the platforms' terms of service and a research session can be banned. They are off by default. Decide whether to turn any on, and never on a machine that holds publishing tokens.
- [ ] Decide: keep the `Co-Authored-By` trailer on commits? It is on every commit so far.

