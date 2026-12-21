# Studio

Studio runs one video pipeline per brand. A brand pairs a YouTube channel with an Instagram account. Start with a recorded day, inspect the decisions and check each destination separately.

## State today

Checked on 21 December 2026 against `88fda6d54299a7912d506a02be14c814dc5984ac` with Node 26.15.0 and pnpm 12.28.0. Examples use clean embedded databases in disposable copies. Commands show selected output lines from those runs. The CLI can also print `.env not found. Continuing without it.` when no environment file exists. IDs, dates and absolute paths will vary.

- **Research** read 57 items from 11 recorded sources, 55 official and two licensed. One repeat was dropped. The editor approved four of ten shortlisted topics and rejected six. Repeating the day returned its stored decisions.
- **Production and review** have topic-specific recordings for all four demo ideas. The writer stops for an unrecorded topic. The packager can fall back to the script. The reviewer blocked a planted 90% claim and passed the 50% correction. The real day resumed after browser failures. Four videos reached `measured` with five confirmed dry-run posts. Three YouTube bookings missed their freshness deadlines and remained held.
- **Publishing and measurement** use simulated platforms and a clock that advances through 24 hours, 72 hours and seven days. Both 14-day simulations finished with 14 posts per platform, no misses and no duplicates. The fault run recovered four Instagram holds.
- **Operations** include brand creation, daily schedules, a shared publishing pause, review decisions, results, reports and alert delivery. A continuation run of `pnpm check` passed 111 files and 1,732 tests with three expected failures (1,735 total) in 112.89 s. Earlier runs under load hit timeouts and an intermittent word split (`PROPOSE / D`).
- **Simulation boundaries** include recorded agent answers, synthetic and captured research responses, lexical embeddings, timed tones and fake platform responses. FFmpeg, the renderer, files and database writes are real when running production. Footage editing and a dedicated Results screen are plans at this commit.
- **External services** have separate switches. No real Google or Meta consent, platform upload, live metrics, Claude agent call, ElevenLabs narration, Voyage embedding, Telegram delivery or remote S3 deployment was verified here. The project reports no real publishing account or upload. The [collector report](docs/reports/g3-collectors.md) records public YouTube downloads and logged-out Instagram refusals. Recorded research also includes captured RSS and Hacker News data.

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
Research for demo, 2026-12-21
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
3774a0e1-016f-43a2-9858-45a970b7e9c7  TypeScript’s Content Mapper and the misplaced error underline  candidate / awaiting_approval  This is a tooling change viewers can test in one file. Reproduce the diagnostic on a named compiler and plugin build before showing the comparison. Keep the version-specific example for four days.
approve 3774a0e1-016f-43a2-9858-45a970b7e9c7  reject 3774a0e1-016f-43a2-9858-45a970b7e9c7 --reason <text>  release 3774a0e1-016f-43a2-9858-45a970b7e9c7 --to candidate|approved
```

For a dry rehearsal that approves routine holds, use a fresh demo database. The output below comes from resuming after [browser launch failures](docs/guide/operating.md#rehearse-a-day). Allow time for rendering both aspect ratios. The command makes decisions on your behalf. Omit the approval flag to stop at the gates.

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

To examine individual decisions instead, follow [operating](docs/guide/operating.md). Start the [dashboard](docs/guide/dashboard.md) after the CLI exits. The embedded database admits one process.

## Publishing rules

- Generate original work. The writer receives the brief without copied transcript text. Optional research collectors use separate sessions. Publishing uses only the official platform adapters.
- A brand owns its media. Topic locks, account bindings and media digests guard against cross-channel reuse. The publisher owns credentials and checks both video and cover.
- A live send needs a passing live independent review of the current material. A sign-off cannot replace it. Reviews are append-only. Title tests are refused. Two reviewed covers may be compared.
- Publishing defaults to dry run. A private YouTube upload needs a second call at its slot after another gate check. Reconnect older grants before enabling live dispatch. See [going live](docs/guide/going-live.md).

## Every `pnpm` script

Run these from the repository root. See the [verification log](docs/guide/development.md#verification) for output, failures and commands not run for this guide.

| Root script | Action |
| --- | --- |
| `lint` | ESLint over the workspace |
| `typecheck` | Recursive package checks with no early bail |
| `test` | Default Vitest suite with embedded databases |
| `check` | Lint, typecheck, then test |
| `test:pg` | Default suite using disposable databases on local Postgres |
| `test:stack` | Postgres plus MinIO integration cases |
| `test:render` | Geometry, components, styles, browser rendering, concurrency and production streams |
| `test:temporal` | Workflow tests with local Temporal test servers |
| `format` | Prettier writes files throughout the workspace |
| `studio` | Run the TypeScript CLI, loading the root environment file if present |
| `db:migrate` | Apply migrations and seed demo data |
| `stack:up` | Start Compose and wait for health |
| `stack:down` | Stop Compose and retain volumes |
| `worker` | Reconcile daily schedules, dispatch work each minute, check health every six hours, learn hourly and poll configured alerts |

The dashboard package separately exposes `dev`, `build`, `start`, `typecheck`, `smoke`, `budget` and `screens`. See [dashboard](docs/guide/dashboard.md).

## Every `pnpm studio` command

```bash
pnpm studio help
```

Exit 0.

```text
Studio

Usage:
  pnpm studio collectors status|install|test [--brand demo] [--url URL]                                 Inspect, install or smoke-test isolated research collectors.
  pnpm studio research --brand <slug> [--day YYYY-MM-DD] [--json]                                       Scout, brief and rule on today's topics for one brand.
  pnpm studio run-day --brand <slug> [--day YYYY-MM-DD] [--approve-held] [--limit N]                    Run research, production and review through measured dry-run posts.
  pnpm studio schedule status | sync                                                                    Inspect or reconcile daily brand schedules in Temporal.
  pnpm studio produce --brand <slug> [--video <id>] [--topic "<text>"]                                  Turn an approved topic into finished videos.
  pnpm studio review --video <id>                                                                       Package and independently review a rendered video.
  pnpm studio review-demo                                                                               Block a planted pricing error and review the correction offline.
  pnpm studio inbox                                                                                     Show holds, reasons and permitted decisions.
  pnpm studio approve <video>                                                                           Approve a held topic or sign off its reviewed package.
  pnpm studio reject <video> --reason <text>                                                            Reject a held video and record why.
  pnpm studio release <video> --to <state> | --platform youtube|instagram                               Return a held video to an allowed stage.
  pnpm studio kill-switch on|off|status                                                                 Pause or resume publishing across all brands.
  pnpm studio accounts                                                                                  Show account status, token age and last reported quota.
  pnpm studio alerts [--send]                                                                           List open alerts and optionally send unsent alerts to Telegram.
  pnpm studio autonomy --brand <slug> --mode <mode>                                                     Set approve_all, approve_flagged or automatic.
  pnpm studio brand list | show <slug> | add <file> | set <slug> [--pause|--resume] [--profile <file>]  Add JSON with slug, name, language, styles (slugs) and profile. --profile replaces the profile only.
  pnpm studio simulate --days 14 [--faults]                                                             Run isolated dry-run arrivals on a manual clock.
  pnpm studio demo-world [--days 14] [--render | --no-render] [--reset]                                 Build a simulated studio, or remove only its dry-run data.
  pnpm studio report --brand <slug> [--week YYYY-Www]                                                   Print and save a brand's weekly performance report.
  pnpm studio results --brand <slug> [--slots on|off]                                                   Show confirmed posts and observed performance.

Options for every command:
  --verbose   Show log lines (they go to stderr).

With no .env the commands run fully offline: recorded sources, recorded agent
answers and an embedded database under .studio/.
```

Help also accepts `help` and `-h` as the first argument. The help footer describes the pipeline defaults. Schedule commands still need Temporal, and installing collectors needs a network connection.

## Known problems

1. **Citation coverage.** Review reads five synthetic pages. An unknown URL gives `reviewer_unsure` even with live agents. No general citation reader is connected. This limits live review.
2. **Missing cause on storage failure.** With an unreachable MinIO endpoint all four topics stopped with `Voicing the script failed after retries.` Exit 1. Verbose production reported no failed agent runs. No alert appeared.
3. **Subcommand help.** The parser rejects `--help` after a command name. Use top-level help.
4. **Text layout under load.** Production reproduced the split `EXPERIMENT / AL` and held the video after two repairs. The [layout investigation](docs/briefs/r7-layout-under-load.md) records a split word on a busy machine and a pass with the same inputs when quiet. This differs from the patched Chrome response race.
5. **Editor activity replay.** A repeated editor activity can spend the budget twice. Replaying a stored day is a different operation.
6. **One-sided authorization loss.** The affected destination stays held but the video can become published when its peer confirms. This follows the recorded decision and conflicts with the brief’s video hold.
7. **Devanagari digits.** The package validator can miss an invented figure. Check the numbers against the narration. Items 5–7 are the [expected failures](docs/ROBUSTNESS.md#three-expected-failures).
8. **Instagram research grant.** Publishing consent does not supply the separate Facebook discovery authorization. Accounts has no discovery connection flow. The logged-out reels collector is disabled.
9. **Browser selection.** Production and thumbnail generation look for cached shells in different directories. Installed Chrome failed to launch in this environment. Three videos rendered but stopped making covers. Set the absolute executable path before startup. The [recovery run](docs/guide/operating.md#rehearse-a-day) reached review.
10. **Checks under load.** Concurrent runs exceeded test deadlines, including those for the demo day and world. See [verification](docs/guide/development.md#verification) for counts. An earlier ordinary check also reproduced a `PROPOSE / D` word split without the separate video jobs; a subsequent `pnpm check` run passed all 111 files (1,732 passed, 3 expected failures, 112.89 s). Next’s development watcher also reported `EMFILE` here. Polling served Today.
11. **Weekly counts and views disagree.** The report excluded simulated future releases from the number of posts but included their 24-hour views. It printed zero Instagram posts and 1,152 views across four posts.

See [troubleshooting](docs/guide/troubleshooting.md) for the evidence, recovery steps and why results can be empty after a measured dry run.

## The guide

- [Operating](docs/guide/operating.md) covers commands, holds, alerts and schedules.
- [Dashboard](docs/guide/dashboard.md) covers sign-in, decisions and the six screens.
- [How it works](docs/guide/how-it-works.md) traces the 12 states, agents and delivery.
- [Going live](docs/guide/going-live.md) covers settings, grants, rotation and unverified paths.
- [Brands](docs/guide/brands.md) shows a working JSON example and the five library styles.
- [Troubleshooting](docs/guide/troubleshooting.md) maps symptoms to checks.
- [Data](docs/guide/data.md) covers storage, inspection and backups.
- [Development](docs/guide/development.md) maps packages, tests and the verification run.

## Repo map

| Path | Holds |
| --- | --- |
| `apps/cli` | The `pnpm studio` command, one file per command in `src/commands/` |
| `apps/dashboard` | The Next.js operator console |
| `packages/core` | Schemas, state transitions, configuration and redaction |
| `packages/db` | SQL migrations, Postgres and embedded PGlite drivers, queries, the only video-state writer, the demo seed |
| `packages/agents` | Agent runner (Claude Agent SDK or recorded answers), one role per stage, the scout and its sources, recorded fixtures |
| `packages/media` | Speech text, voice, captions timing, music, FFmpeg loudness and preflight |
| `packages/render` | Remotion project, 19 components, design tokens per brand, fonts, the render driver, thumbnails |
| `packages/storage` | Object store: local disk or S3 |
| `packages/publisher` | Token vault, YouTube and Instagram adapters (live and fake), scheduler, quota ledger, publish service, health check |
| `packages/workflows` | Stage activities and orchestration, run in-process or on Temporal; the worker |
| `brain/` | Markdown notes the agents read: `controller/` for all brands, one folder per brand |
| `docs/` | `BRIEF.md` (the spec), audits, research, worker briefs, this guide |
| `scripts/` | `ci.sh` (the gate), `land-pr.sh` and `pr-unit.sh` (landing work as pull requests) |
| `.studio/` | Local state, git-ignored: embedded database, object files, render cache, collectors and dry-run notes |
