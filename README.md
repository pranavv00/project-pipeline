# Studio

Studio is an agent-run video studio. For each brand (one YouTube channel paired with one Instagram account) it finds rising topics, writes a script, renders a video in 9:16 and 16:9, packages it, has an independent agent review it, schedules it, publishes it through the official APIs, then measures the results and learns. We are its only operators; this file and `docs/guide/` are our manual.

## State today

Checked on 21 December 2026 against commit `4709099`, by running every command below.

What truly works, offline, with no keys:

- Research: 46 items from 6 recorded sources, scored, briefed and ruled on by the editor-in-chief. Runs once per brand per day.
- Production: an approved topic becomes two real MP4 files (1080x1920 and 1920x1080, H.264 and AAC, about 54 s), with burned-in captions, synthesised music and a resumable per-scene render cache.
- The review gate, the state machine, the kill switch, autonomy modes, holds and operator decisions, from both the CLI and the dashboard.
- `review-demo`: a planted factual error is blocked and the corrected script passes.
- `simulate`: 14 days of dry-run publishing to fake platforms, zero missed and zero doubled posts, with and without injected faults.
- The dashboard's six screens on the real local database.
- `pnpm check`: 72 test files, 846 passed, 30 expected failures (known gaps pinned as tests), `== ci passed`.

What does not work yet:

- A real research topic cannot get past packaging offline. `review` and `run-day` stop at `needs_human / stage_failed: Unable to build a valid package.` because the packager has no recorded answer for these topics and no offline fallback. So no real topic has ever reached `reviewed`, a dry-run post or a measurement. See [Known problems](#known-problems).
- The offline script is a generic template ("Write down the result you expect before you begin."), not a script about the topic, and the offline voice is tones, not speech. The video proves the machinery, not the content.

What is simulated: agents (recorded answers), research sources (recorded HTTP), embeddings, voice, both platforms (fake YouTube and Instagram in memory), and the 14-day run.

What has never touched a real service: the Claude Agent SDK runner, live research sources, ElevenLabs, Voyage, the YouTube Data API, the Instagram API, OAuth with Google or Meta, and S3 outside local MinIO. No account has ever been connected and nothing has ever been uploaded.

## Quick start

Needs Node 22 or later (developed on Node 26), pnpm 12, FFmpeg and ffprobe on the PATH (`brew install ffmpeg`), and Google Chrome installed (the renderer uses it when no Remotion headless shell is cached in `node_modules/.remotion`).

```bash
pnpm install
pnpm check                                   # about 100 s. Ends with "== ci passed".
pnpm studio research --brand demo            # about 2 s
```

Do not create `.env` yet. With no `.env` every command is offline and uses an embedded database in `.studio/pglite`. Each command first prints `.env not found. Continuing without it.`; that is Node, and harmless. If you already have a `.env` that points at Postgres, prefix commands with `DATABASE_URL=` to force the embedded database.

`research` prints the sources it read, then the topics:

```text
Research for demo, 2026-12-21

Sources
  youtube_channel  10 read (10 new, 0 refreshed)
  youtube_chart    2 read (2 new, 0 refreshed)
  rss              20 read (20 new, 0 refreshed)
  reddit           2 read (2 new, 0 refreshed)
  hackernews       10 read (10 new, 0 refreshed)
  instagram        2 read (2 new, 0 refreshed)
  1 repeats and duplicates dropped

Topics the editor-in-chief approved: 4

1. India’s rules for app stores explained
   APPROVED BY THE EDITOR, WAITING FOR YOU
   ...
Rejected: 6
  ...
4 topics are waiting for your approval before anything is made.
```

Then approve one and make it:

```bash
pnpm studio inbox                                      # lists the 4 held topics with their ids
pnpm studio approve <video-id>                         # prints "<id> approved"
pnpm studio produce --brand demo --video <video-id>    # several minutes; see below
```

`produce` prints each stage and the two files:

```text
Video 7878d429-2059-4766-992d-e3c520ebc296
Script written
Scenes planned
Voice and captions ready
Rendered 9:16 and 16:9
Frame check passed
9:16 /…/.studio/objects/videos/7878d429-…/production/0/9x16/video.mp4
16:9 /…/.studio/objects/videos/7878d429-…/production/0/16x9/video.mp4
```

The brief says about 90 seconds. On our machine, with other renders running, the first attempt took 6 min 40 s and failed in the renderer; after `pnpm studio release <id> --to planned` the second attempt reused the 34 finished scenes and finished in 2 min 25 s. See [troubleshooting](docs/guide/troubleshooting.md#render-failed-after-retries).

Open the MP4 in QuickTime. Expect generic placeholder lines and a tone track, not a real news script.

## A first day as operator

| Step | CLI | Dashboard |
| --- | --- | --- |
| Research | `pnpm studio research --brand demo` | Autopilot: sources read, new and refreshed, and every idea with its verdict and reason. Research itself is started from the CLI only. |
| Decide topics | `pnpm studio inbox`, then `approve <id>` or `reject <id> --reason "<why>"` | Today, lane "Needs you": **Approve topic** or **Reject…** with a reason |
| Make the video | `pnpm studio produce --brand demo --video <id>` | Today, lane "Being made" shows progress. Production is started from the CLI only. |
| Review | `pnpm studio review --video <id>` | Controller: the approval queue with scores and reasons; **Approve video** after a pass on `approve_all` |
| Dry-run post | `pnpm studio run-day --brand demo --approve-held` takes every approved topic through production, review, the dry-run post and the measurements | Today: Scheduled, then Posted today; Controller shows the slots and quota |
| Report | `pnpm studio report --brand demo` | Brain: "What we learned" and the weekly report |

Today the review step and everything after it stop at packaging for real topics. To see the review gate work, run `pnpm studio review-demo`:

```text
Planted 90% instead of 50% — BLOCKED — sent back to writer (approved) — facts: L2: https://kestrel.example/release does not support 90%. Source figures: 50%, 200, 100, 40, 4000, 8000, 80, 8000.
Restored 50% — PASS (reviewed) — Clear explanation of the hosted rate cut.
```

Start the dashboard after the CLI commands, not beside them (see [Known problems](#known-problems)):

```bash
pnpm --filter @studio/dashboard dev -p 3100            # http://127.0.0.1:3100
```

The step-by-step version is [operating.md](docs/guide/operating.md).

## Rules that cannot be switched off

From `docs/BRIEF.md`. There is no setting for any of them.

| Rule | What enforces it |
| --- | --- |
| Original content only; no one else's footage or audio | The analyst's brief is retried if it copies source wording (`packages/agents/src/roles/format-brief.ts`); the writer never sees transcript text; music is synthesised in-house (`packages/media/src/music`); the reviewer scores originality |
| Official APIs only; no scraping, browser automation of social sites or proxies | The only platform code is the YouTube Data API v3 and Instagram API adapters (`packages/publisher/src/live.ts`); Instagram research uses Business Discovery only |
| Each brand has its own niche and look; the same video never goes to two of our channels | `topic_locks` stop two brands taking one topic; a trigger ties each publication to its brand's account (`0006_publisher.sql`); one channel per brand per platform (unique constraints) |
| Agents never see account tokens | `packages/agents` cannot import the publisher (tested); the agent SDK process gets only `PATH` and `ANTHROPIC_API_KEY`; tokens are sealed with AES-256-GCM in `accounts.token_ciphertext` |
| Fail closed: an unavailable or unsure reviewer means nothing publishes and the video goes to `needs_human` | The state machine (`packages/core/src/video-state.ts`) and database triggers refuse `reviewed` without a stored review of the current package; the publisher checks the review again before every upload |
| `PUBLISH_MODE` defaults to `dry_run`; only the exact word `live` publishes | `packages/core/src/config.ts` rejects any other value at startup; the live adapter and every HTTP call check `PUBLISH_MODE` again; `run-day` refuses to run live |

## Repo map

| Path | Holds |
| --- | --- |
| `apps/cli` | The `pnpm studio` command, one file per command in `src/commands/` |
| `apps/dashboard` | The Next.js operator console |
| `packages/core` | zod schemas, the 12-state machine, config, logger with redaction. No I/O. |
| `packages/db` | SQL migrations, Postgres and embedded PGlite drivers, queries, the only video-state writer, the demo seed |
| `packages/agents` | Agent runner (Claude Agent SDK or recorded answers), one role per stage, the scout and its sources, recorded fixtures |
| `packages/media` | Speech text, voice, captions timing, music, FFmpeg loudness and preflight |
| `packages/render` | Remotion project, 15 components, design tokens per brand, fonts, the render driver, thumbnails |
| `packages/storage` | Object store: local disk or S3 |
| `packages/publisher` | Token vault, YouTube and Instagram adapters (live and fake), scheduler, quota ledger, publish service, health check |
| `packages/workflows` | Stage activities and orchestration, run in-process or on Temporal; the worker |
| `brain/` | Markdown notes the agents read: `controller/` for all brands, one folder per brand |
| `docs/` | `BRIEF.md` (the spec), audits, research, worker briefs, this guide |
| `scripts/` | `ci.sh` (the gate), `land-pr.sh` and `pr-unit.sh` (landing work as pull requests) |
| `.studio/` | Local state, git-ignored: embedded database, object files, render cache |

## Every `pnpm` script

| Script | What it does |
| --- | --- |
| `pnpm check` | Lint, typecheck and the offline test suite (`scripts/ci.sh`). No Docker, no keys, no network. |
| `pnpm lint` | ESLint over the repo |
| `pnpm typecheck` | `tsc --noEmit` in every package |
| `pnpm test` | The offline vitest suite on embedded PGlite |
| `pnpm test:pg` | The same suite against the compose Postgres |
| `pnpm test:stack` | The same suite against the compose Postgres and MinIO |
| `pnpm test:render` | Remotion render tests (downloads a headless browser once) |
| `pnpm test:temporal` | Temporal integration tests (downloads a test server once) |
| `pnpm format` | Prettier over the repo |
| `pnpm studio <command>` | The operator CLI, below |
| `pnpm db:migrate` | Apply migrations and seed the demo brand on the database `DATABASE_URL` names |
| `pnpm stack:up` | Start Postgres, MinIO and Temporal from `docker-compose.yml` and wait until healthy |
| `pnpm stack:down` | Stop them (data stays in Docker volumes) |
| `pnpm worker` | The Temporal worker: publishing dispatch every minute, account health every 6 hours, learning every hour |
| `pnpm --filter @studio/dashboard dev -p <port>` | The dashboard in development mode on 127.0.0.1 |
| `pnpm --filter @studio/dashboard build` / `start` | Production build and server of the dashboard |
| `pnpm --filter @studio/dashboard smoke` | Starts the built dashboard on a temporary database and fetches every route |

## Every `pnpm studio` command

| Command | What it does |
| --- | --- |
| `research --brand <slug> [--day YYYY-MM-DD] [--json]` | Scout, brief and rule on the day's topics. A second run the same day prints the first result. |
| `inbox` | Every held video with its reason and the decisions allowed, then held publications |
| `approve <video>` | Approve a held topic, or sign off a reviewed package |
| `reject <video> --reason <text>` | End a held video in `failed`, keeping the reason |
| `release <video> --to <state>` | Send a held video back to a stage, or retry the stage it was held at |
| `produce --brand <slug> [--video <id>] [--topic "<text>"]` | Script, scenes, voice, captions, render and frame check |
| `review --video <id>` | Package and independently review a rendered video |
| `review-demo` | The planted-error demonstration of the review gate, on its own throwaway database |
| `run-day --brand <slug> [--day] [--approve-held] [--limit N]` | Research, then each topic through production, review, a dry-run post and measurements on a manual clock. Refuses `PUBLISH_MODE=live`. |
| `kill-switch on\|off\|status` | Pause or resume all publishing |
| `accounts` | Each account's status, token age, quota and last health check |
| `autonomy --brand <slug> --mode <mode>` | Set `approve_all`, `approve_flagged` or `automatic` |
| `simulate --days 14 [--faults]` | 14 days of dry-run publishing on a throwaway database |
| `report --brand <slug> [--week YYYY-Www]` | Print and save the weekly report |
| `help` | The usage text. Every command also takes `--verbose` to show log lines on stderr. |

## Known problems

Found while writing this guide. Exact output is in [troubleshooting.md](docs/guide/troubleshooting.md).

1. **No real topic gets past packaging offline.** `review --video <id>` and `run-day --approve-held` end in `needs_human / stage_failed — Unable to build a valid package.` The agent log says `no recording at …/fixtures/agents/packager/<key>.json and no offline answer`. `run-day` still exits 0.
2. **The reviewer can only read one source offline.** It reads cited pages through a reader that knows only `https://kestrel.example/release`, so even with a package every other script would be held `reviewer_unsure` ("Missing evidence for <url>"). Nothing in the product passes a real reader.
3. **Render failures under load.** The first `produce` failed after 6 min 40 s with `Rendering failed after retries. Error: Visited "http://localhost:3005/index.html" but got no response.` Releasing to `planned` resumed and finished.
4. **The CLI and the dashboard can open the embedded database at the same time, silently.** With the dashboard running, `pnpm studio kill-switch on` succeeded but the dashboard still showed "Pause all publishing" (not paused). Each process works on its own copy; writes can be lost. Stop one before using the other, or use Postgres.
5. **The dashboard README's port flag fails.** `pnpm --filter @studio/dashboard dev -- -p 3100` fails with `Invalid project directory provided, no such directory: …/apps/dashboard/-p`. Use `dev -p 3100` with no `--`.
6. **`report` and `run-day` write into the git tree.** The weekly report goes to `brain/demo/dry_run/reports/<week>.md`, and learning notes to `brain/demo/dry_run/`. That folder is not git-ignored.
7. **Nothing starts research or production on a schedule.** `pnpm worker` only dispatches publishing, checks account health and runs learning. Every day must be started by hand from the CLI.
8. **There is no way to add a brand** except editing `packages/db/src/seed.ts` or raw SQL, and the seed overwrites the demo brand's profile on every start.
9. **`.env.example` is out of step with the code.** It lacks `GOOGLE_OAUTH_REDIRECT_URI`, `META_REDIRECT_URI`, `GOOGLE_PROJECT_ID` and the three Reddit variables, and lists `PEXELS_API_KEY`, `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, which nothing reads. Alerts are stored in the database only; nothing sends them anywhere.
10. **`PROGRESS.md` is out of date.** It says M2 to M6 are in progress and research approves 5 topics; the code has all of them merged and research approves 4 and rejects 6.

## The guide

- [operating.md](docs/guide/operating.md): every operator task, holds and what each allows, kill switch, autonomy, held posts, paused accounts, failed renders.
- [dashboard.md](docs/guide/dashboard.md): each screen and where every number comes from.
- [how-it-works.md](docs/guide/how-it-works.md): the 12 states, each stage, the review gate, the agent runner and budgets, offline versus live, Temporal versus in-process.
- [going-live.md](docs/guide/going-live.md): Google and Meta setup, `VAULT_KEY`, every environment variable, what has never been tested.
- [brands.md](docs/guide/brands.md): adding a brand, its profile, notes, styles, slots, sources and autonomy.
- [troubleshooting.md](docs/guide/troubleshooting.md): symptoms, causes and fixes.
- [data.md](docs/guide/data.md): tables, object storage, `.studio/`, `brain/`, logs; reset, back up, inspect.
- [development.md](docs/guide/development.md): code layout, adding commands, stages, components, styles and migrations; tests; how work is built and landed.
