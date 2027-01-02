# Studio

Studio runs one video pipeline per brand. A brand pairs a YouTube channel with an Instagram account. Start with a recorded day, inspect the decisions and check each destination separately.

## State today

Checked on 29 December 2026 against `041da94`. The research, inbox, simulation, collector and help commands were run again that day on clean embedded databases. The `run-day` table under Quick start and the longer outputs in the guide date from 21 December 2026 at `88fda6d`, with Node 26.15.0 and pnpm 12.28.0. Commands show selected output lines. The CLI can also print `.env not found. Continuing without it.` when no environment file exists. IDs, dates and absolute paths will vary.

- **Research** read 57 items from 11 recorded sources, 55 official and two licensed. One repeat was dropped. The editor approved four of ten shortlisted topics and rejected six. Repeating the day returned its stored decisions.
- **Production and review** have topic-specific recordings for all four demo ideas. The writer stops for an unrecorded topic. The packager can fall back to the script. On 21 December the reviewer blocked a planted 90% claim and passed the 50% correction, and four videos reached `measured` with five confirmed dry-run posts. Three YouTube bookings missed their freshness deadlines and remained held. That full day was not run again for this check.
- **Your own footage** becomes a captioned reel in one of ten looks, from [the Your clip screen or `pnpm studio edit`](docs/guide/footage.md). One long recording becomes [several shorts](docs/guide/shorts.md), from the Shorts screen or `pnpm studio shorts`. [Podcasts](docs/guide/podcasts.md) and [films](docs/guide/films.md) have their own commands. Podcasts also have a screen. No clip, podcast or film was rendered for this check.
- **Publishing and measurement** use simulated platforms and a clock that advances through 24 hours, 72 hours and seven days. Both 14-day simulations finished with 14 posts per platform, no misses and no duplicates. The fault run recovered four Instagram holds.
- **Operations** include brand creation, daily schedules, a shared publishing pause, review decisions, a Results screen, reports and alert delivery. On 29 December `pnpm check` passed 181 files and 3,713 tests with no expected failures. `pnpm test:render` passed 18 files and 1,823 tests.
- **Simulation boundaries** include recorded agent answers, synthetic and captured research responses, lexical embeddings, timed tones and fake platform responses. FFmpeg, the renderer, files and database writes are real when running production.
- **Desktop and multi-user work** is partial. `apps/desktop` holds an Electron shell. The database keeps workspaces apart with row-level security, but there is no user sign-in, billing or hosted deployment. See [what is not built yet](PROGRESS.md#not-built-yet).
- **External services** have separate switches. No real Google or Meta consent, platform upload, live metrics, pipeline run with live agents, ElevenLabs narration, Voyage embedding, Telegram delivery or remote S3 deployment was verified here. The [collector report](docs/reports/g3-collectors.md) records public YouTube downloads and logged-out Instagram refusals. Recorded research also includes captured RSS and Hacker News data.

## Quick start

Use Node 22.12 or newer, the pinned pnpm, FFmpeg and ffprobe. For rendering, use a local Chrome installation or point `REMOTION_BROWSER_EXECUTABLE` at a compatible headless shell. Start without a root `.env` and without inherited service credentials. The sample environment selects Postgres and MinIO. An empty `DATABASE_URL` only switches the database.

```bash
pnpm install
```

Exit 0.

```text
Done in 6m 28.9s using pnpm v12.28.0
```

```bash
pnpm studio research --brand demo
```

Exit 0.

```text
Research for demo, 2026-12-29
  official total  55 read, 0 watched
  licensed total  2 read, 0 watched
Topics the editor-in-chief approved: 4
1. India’s rules for app stores explained
2. Testing Hindi support in open speech models
3. India’s satellite internet launch and network coverage
4. TypeScript’s Content Mapper and the misplaced error underline
Rejected: 6
4 topics are waiting for your approval before anything is made.
```

```bash
pnpm studio inbox
```

Exit 0.

```text
73dd3101-d7f7-449c-bee5-641262d7c8ab  TypeScript’s Content Mapper and the misplaced error underline  candidate / awaiting_approval  This is a tooling change viewers can test in one file. Reproduce the diagnostic on a named compiler and plugin build before showing the comparison. Keep the version-specific example for four days.
approve 73dd3101-d7f7-449c-bee5-641262d7c8ab  reject 73dd3101-d7f7-449c-bee5-641262d7c8ab --reason <text>  release 73dd3101-d7f7-449c-bee5-641262d7c8ab --to candidate|approved
```

For a dry rehearsal that approves routine holds, use a fresh demo database. The output below is from 21 December 2026, resumed after [browser launch failures](docs/guide/operating.md#rehearse-a-day). Allow time for rendering both aspect ratios. The command makes decisions on your behalf. Omit the approval flag to stop at the gates.

```bash
pnpm studio run-day --brand demo --approve-held
```

Exit 0.

```text
DRY RUN  demo  2026-12-21  research already ran
video                                 title                                                  final state  youtube     instagram  stopped
3a3daf27-af9f-46ef-834c-1a23d09d6e24  India's app store rule: does your Friday build count?  measured     held stale  confirmed  publishing — youtube held (stale)
8575393e-3c18-49a8-a41d-60ec9aa2a004  Hindi dictation and the PIN code that lost a digit     measured     confirmed   confirmed  —
15c487cb-5050-4316-bbe0-b738345f8bc4  Satellite internet at PIN 341001: book it or wait?     measured     held stale  confirmed  publishing — youtube held (stale)
4627ec38-b250-434c-804e-2b9fb55df848  TypeScript's Content Mapper: the underline goes home   measured     held stale  confirmed  publishing — youtube held (stale)
```

To examine individual decisions instead, follow [operating](docs/guide/operating.md). Start the [dashboard](docs/guide/dashboard.md) after the CLI exits, then open the sign-in link it prints. The embedded database admits one process.

## Publishing rules

- Generate original work. The writer receives the brief without copied transcript text. Optional research collectors use separate sessions. Publishing uses only the official platform adapters.
- A brand owns its media. Topic locks, account bindings and media digests guard against cross-channel reuse. The publisher owns credentials and checks both video and cover.
- A live send needs a passing live independent review of the current material. A sign-off cannot replace it. Reviews are append-only. Title tests are refused. Two reviewed covers may be compared.
- Publishing defaults to dry run. A private YouTube upload needs a second call at its slot after another gate check. Reconnect older grants before enabling live dispatch. See [going live](docs/guide/going-live.md).

## Every `pnpm` script

Run these from the repository root. See the [verification log](docs/guide/development.md#verification) for output, failures and commands not run for this guide.

| Root script     | Action                                                                                                                      |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `lint`          | ESLint over the workspace                                                                                                   |
| `typecheck`     | Recursive package checks with no early bail                                                                                 |
| `test`          | Default Vitest suite with embedded databases                                                                                |
| `check`         | Lint, typecheck, then test                                                                                                  |
| `test:pg`       | Default suite using disposable databases on local Postgres                                                                  |
| `test:stack`    | Postgres plus MinIO integration cases                                                                                       |
| `test:voice`    | Download the Kokoro voice model if it is missing, then speak a test line with it                                            |
| `test:render`   | Geometry, components, styles, browser rendering, concurrency and production streams                                         |
| `test:temporal` | Workflow tests with local Temporal test servers                                                                             |
| `format`        | Prettier writes files throughout the workspace                                                                              |
| `studio`        | Run the TypeScript CLI, loading the root environment file if present                                                        |
| `db:migrate`    | Apply migrations and seed demo data                                                                                         |
| `stack:up`      | Start Compose and wait for health                                                                                           |
| `stack:down`    | Stop Compose and retain volumes                                                                                             |
| `worker`        | Reconcile daily schedules, dispatch work each minute, check health every six hours, learn hourly and poll configured alerts |

The dashboard package separately exposes `dev`, `build`, `start`, `typecheck`, `smoke`, `budget` and `screens`. See [dashboard](docs/guide/dashboard.md).

## Every `pnpm studio` command

```bash
pnpm studio help
```

Exit 0.

```text
Studio

Usage:
  pnpm studio collectors status|install|test [--brand demo] [--url URL]                                                                                                                     Inspect, install or smoke-test isolated research collectors.
  pnpm studio providers <list|add|remove|test|route|doctor>                                                                                                                                 Manage agent instances. Only test spends quota.
  pnpm studio research --brand <slug> [--day YYYY-MM-DD] [--json]                                                                                                                           Scout, brief and rule on today's topics for one brand.
  pnpm studio run-day --brand <slug> [--day YYYY-MM-DD] [--approve-held] [--limit N]                                                                                                        Run research, production and review through measured dry-run posts.
  pnpm studio schedule status | sync                                                                                                                                                        Inspect or reconcile daily brand schedules in Temporal.
  pnpm studio produce --brand <slug> [--topic "<text>"] | produce --video <id> [--brand <slug>]                                                                                             Turn an approved topic into finished videos.
  pnpm studio film --brand <slug> --topic "<text>" [--chapters <n>] [--minutes <n>] | film --video <id>                                                                                     Research, write and render a documentary in chapters, drawn in code.
  pnpm studio film-proof --fixture <path> [--benchmark]                                                                                                                                     Render and mix one documentary chapter with the offline voice.
  pnpm studio edit --brand <slug> --clip <file> --own [--look <name>] [--topic "<text>"] [--language hinglish|hi|en] [--length <seconds>] | edit --video <id> [--words | --correct <file>]  Edit a clip you filmed into a reviewed reel.
  pnpm studio podcast --clip <file> --own [--out <file.mp4>]                                                                                                                                Cut one wide recording of two people so the picture shows whoever is talking.
  pnpm studio shorts <file> --own [--count <1-10>] [--length <20-90>] [--language hinglish|hi|en] [--look <name>] [--out <folder>]                                                          Turn one long recording of yourself into several finished vertical shorts, best first.
  pnpm studio review --video <id>                                                                                                                                                           Package and independently review a rendered video.
  pnpm studio review-demo                                                                                                                                                                   Block a planted pricing error and review the correction offline.
  pnpm studio score-demo                                                                                                                                                                    Render and meter seven original scores and a four-chapter suite.
  pnpm studio inbox                                                                                                                                                                         Show holds, reasons and permitted decisions.
  pnpm studio approve <video>                                                                                                                                                               Approve a held topic or sign off its reviewed package.
  pnpm studio reject <video> --reason <text>                                                                                                                                                Reject a held video and record why.
  pnpm studio release <video> --to <state> [--note <text>] | --platform youtube|instagram                                                                                                   Return a held video to an allowed stage.
  pnpm studio kill-switch on|off|status                                                                                                                                                     Pause or resume publishing across all brands.
  pnpm studio accounts                                                                                                                                                                      Show account status, token age and last reported quota.
  pnpm studio alerts [--send]                                                                                                                                                               List open alerts and optionally send unsent alerts to Telegram.
  pnpm studio autonomy --brand <slug> --mode <mode>                                                                                                                                         Set approve_all, approve_flagged or automatic.
  pnpm studio brand list | show <slug> | add <file> | set <slug> [--pause|--resume] [--profile <file>]                                                                                      Add JSON with slug, name, language, styles (slugs) and profile. --profile replaces the profile only.
  pnpm studio simulate --days 14 [--faults]                                                                                                                                                 Run isolated dry-run arrivals on a manual clock.
  pnpm studio sfx-sheet                                                                                                                                                                     Write every sound and a 20-second demo for each look pack.
  pnpm studio look-sheets [--look <id>]                                                                                                                                                     Draw every motion part in each film look, one contact sheet per shape.
  pnpm studio demo-world [--days 14] [--render | --no-render] [--reset]                                                                                                                     Build a simulated studio, or remove only its dry-run data.
  pnpm studio report --brand <slug> [--week YYYY-Www]                                                                                                                                       Print and save a brand's weekly performance report.
  pnpm studio usage --brand <slug> [--day YYYY-MM-DD]                                                                                                                                       Show agent tokens and cost for a day, by role and by video.
  pnpm studio results --brand <slug> [--slots on|off]                                                                                                                                       Show confirmed posts and observed performance.

Options for every command:
  --verbose   Show log lines (they go to stderr).

With no .env the commands run fully offline: recorded sources, recorded agent
answers and an embedded database under .studio/.
```

Help also accepts `help` and `-h` as the first argument. The help footer describes the pipeline defaults. Schedule commands still need Temporal, installing collectors needs a network connection, and a film needs live agents.

## Known problems

1. **Citations to PDFs.** With live agents, review reads cited HTML and plain-text pages from the public web. It cannot read a PDF. A video that cites one is held as `reviewer_unsure`. With recorded agents, review still reads only five recorded pages.
2. **Subcommand help.** The parser rejects `--help` after a command name. Use top-level help.
3. **One-sided authorization loss.** When one account loses authorization, its post stays held, but the video becomes published once the other platform confirms. This follows the recorded decision and conflicts with the brief’s video hold. The operator has not yet decided which should win.
4. **Instagram research grant.** Publishing consent does not supply the separate Facebook discovery authorization. Accounts has no discovery connection flow. The logged-out reels collector is disabled.
5. **Checks under load.** On 21 December, concurrent runs exceeded test deadlines, including those for the demo day and world. See [verification](docs/guide/development.md#verification) for counts. Next’s development watcher also reported `EMFILE`, and polling served Today. Neither was tried again on 29 December.

Fixed since 21 December:

- Live review reads the cited web pages.
- A repeated editor activity returns its saved ruling and spends nothing more.
- The package check reads Devanagari digits.
- Production and thumbnail generation choose the same browser.
- The weekly report counts only the views already measured at the time of the report.
- A stage that fails because the object store or database is down names the service and what to do. `produce`, `review`, `run-day`, `edit` and `demo-world` check storage before they change anything.
- A slow frame decode no longer fails a good video, and headlines fit whole words.

See [troubleshooting](docs/guide/troubleshooting.md) for the evidence, recovery steps and why results can be empty after a measured dry run.

## The guide

- [Operating](docs/guide/operating.md) covers commands, holds, alerts and schedules.
- [Footage](docs/guide/footage.md) covers turning a clip you filmed into a reel, in the app or from the command line.
- [Shorts](docs/guide/shorts.md) covers turning one long recording of you into several finished shorts.
- [Podcasts](docs/guide/podcasts.md) covers cutting one wide recording so the picture follows whoever talks.
- [Films](docs/guide/films.md) covers documentaries told in chapters, how to resume one, and what they cost.
- [Dashboard](docs/guide/dashboard.md) covers sign-in, decisions and the ten screens.
- [How it works](docs/guide/how-it-works.md) traces the 12 states, agents and delivery.
- [Going live](docs/guide/going-live.md) covers settings, grants, rotation and unverified paths.
- [Brands](docs/guide/brands.md) shows a working JSON example and the five library styles.
- [Troubleshooting](docs/guide/troubleshooting.md) maps symptoms to checks.
- [Data](docs/guide/data.md) covers storage, inspection and backups.
- [Development](docs/guide/development.md) maps packages, tests and the verification run.

## Repo map

| Path                 | Holds                                                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/cli`           | The `pnpm studio` command, one file per command in `src/commands/`                                                                                                |
| `apps/dashboard`     | The Next.js operator console                                                                                                                                      |
| `apps/desktop`       | The Electron shell that runs Studio as a desktop app                                                                                                              |
| `packages/core`      | Schemas, state transitions, configuration and redaction                                                                                                           |
| `packages/db`        | SQL migrations, Postgres and embedded PGlite drivers, queries, the only video-state writer, the demo seed                                                         |
| `packages/agents`    | Agent runner (recorded answers, the Claude Agent SDK, signed-in CLIs or OpenAI-compatible APIs), one role per stage, the scout and its sources, recorded fixtures |
| `packages/media`     | Speech text, voices, captions timing, music, sound effects, clip cutting and transcription, the podcast editor, FFmpeg loudness and preflight                     |
| `packages/render`    | Remotion project, 44 components, the ten footage looks, 13 film look packs, design tokens per brand, fonts, the render driver, thumbnails                         |
| `packages/storage`   | Object store: local disk or S3                                                                                                                                    |
| `packages/publisher` | Token vault, YouTube and Instagram adapters (live and fake), scheduler, quota ledger, publish service, health check                                               |
| `packages/workflows` | Stage activities and orchestration, run in-process or on Temporal; the worker                                                                                     |
| `brain/`             | Markdown notes the agents read: `controller/` for all brands, one folder per brand                                                                                |
| `docs/`              | `BRIEF.md` (the spec), audits, research, worker briefs, this guide                                                                                                |
| `.claude/skills/`    | Video-editing skills for agents: a router, one for each footage look and ten craft guides                                                                         |
| `scripts/`           | `ci.sh` (the gate), `land-pr.sh` and `pr-unit.sh` (landing work as pull requests), `worker.sh` and `status.sh` (running workers)                                  |
| `.studio/`           | Local state, git-ignored: embedded database, object files, render cache, your clips, shorts and podcasts, agent provider settings, collectors and dry-run notes   |
