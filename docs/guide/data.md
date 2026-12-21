# Where the data lives

Four places hold state: the database (embedded PGlite in `.studio/pglite`, or Postgres), object storage (`.studio/objects`, or S3), the render cache (`.studio/scenes`), and markdown under `brain/`. Logs are thin; the database tables are the real record.
To find out what happened to a video, read `video_events` for it, then `agent_runs`, then `alerts`.

## The database

With `DATABASE_URL` empty, every process opens the embedded Postgres in `.studio/pglite`, relative to the directory you run from (the dashboard uses `<repo>/.studio/pglite`). With `DATABASE_URL` set it uses that Postgres (the compose one is `postgres://studio:studio@localhost:5432/studio`). Every CLI command, the worker and the dashboard apply pending migrations and seed the demo brand when they start.

### Tables that matter

| Table | One row per | Look here for |
| --- | --- | --- |
| `videos` | video | `state`, `held_from`, `hold_reason`, `state_detail` (the last reason in words), `rework_count`, `flagged`, `sensitive`, `priority`, `freshness_deadline`, `review_on_file` |
| `video_events` | state change (append-only) | The full history: `event`, `from_state`, `to_state`, `actor` (stage or `operator`), `detail`, `at` |
| `video_progress` | video | The current activity line shown on Today |
| `artifacts` | versioned output | `kind` (`brief`, `script`, `scene_plan`, `voice`, `captions`, `render`, `frame_check`, `thumbnail`, `package`), `variant` (for example the aspect), `version`, `content` (json), `storage_key` |
| `reviews` | review attempt | `scores` per check, `min_score`, `verdict`, `send_back_to`, `summary`, `reviewer` (`fixture`, the model, or `operator` for our sign-off), `package_artifact_id` |
| `review_assessments` | reviewer answer | Checkpoint so a retry does not ask the reviewer twice |
| `candidates` | researched item | Scores (`outlier_score`, `velocity`, `fit`, `novelty`, `score`), `verdict`, `verdict_reason`, `embedding` |
| `research_runs` | brand and day | `status` and the stored `result` that a second run prints |
| `scout_polls` | source poll | Fetched, new, refreshed, duplicate counts and how it ended (Autopilot) |
| `scout_breakers` | brand and source | Circuit breaker failures and `retry_at` |
| `topic_locks` | topic | Which brand holds a topic, until when |
| `agent_runs` | agent attempt | `role`, `mode`, `model`, `status` (`ok`, `schema_error`, `error`, `over_budget`), `error`, tokens, cost, duration, redacted `input` and `output` |
| `publications` | video and platform | `status`, `status_reason`, `slot_at`, `slot_reason`, `mode`, `platform_post_id`, `platform_url`, `attempts`, `last_error`, `confirmed_at`, `idempotency_key` |
| `publishing_waits` | waiting video | What a publishing workflow is waiting for |
| `accounts` | brand and platform and mode | `status`, `status_reason`, `token_ciphertext` (sealed), token dates, `scopes`, `health`, `last_health_check_at` |
| `quota_ledger` | quota spend (append-only) | YouTube units and uploads per project per Pacific day; Instagram posts per account |
| `metrics` | publication and checkpoint | `stats` at `24h`, `72h`, `7d` |
| `lessons` | lesson | `statement`, `evidence` (10 or more video ids), `status`, `mode` |
| `learning_experiments`, `performance_runs` | experiment, analyst run | Learning state |
| `alerts` | incident | `level`, `kind` (for example `account_paused`, `publication_unknown`, `research_stopped`), `message`, `acknowledged_at` |
| `system_flags` | key | `publishing_paused` (the kill switch), `publisher_heartbeat:<mode>` |
| `brands`, `styles`, `brand_styles` | | See [brands.md](brands.md) |
| `schema_migrations` | applied migration | |

A trigger refuses any direct change to a video's state columns; see [how-it-works.md](how-it-works.md#the-12-states). `video_events` and `quota_ledger` refuse updates and deletes.

### Inspecting

Embedded database, from the repo root, with no other Studio process running:

```bash
node --import tsx --input-type=module -e 'import { openEmbedded } from "./packages/db/src/client.ts"; const db = await openEmbedded(".studio/pglite"); console.table((await db.query(process.argv[1])).rows); await db.close();' "SELECT state, hold_reason, count(*) FROM videos GROUP BY 1,2"
```

What it printed for us:

```text
┌─────────┬───────────────┬─────────────────────┬───────┐
│ (index) │ state         │ hold_reason         │ count │
├─────────┼───────────────┼─────────────────────┼───────┤
│ 0       │ 'failed'      │ null                │ 7     │
│ 1       │ 'needs_human' │ 'stage_failed'      │ 1     │
│ 2       │ 'needs_human' │ 'awaiting_approval' │ 2     │
└─────────┴───────────────┴─────────────────────┴───────┘
```

Useful queries:

```sql
-- the story of one video
SELECT at, actor, event, from_state, to_state, left(detail, 120) FROM video_events WHERE video_id = '<id>' ORDER BY id;
-- why an agent failed
SELECT started_at, role, status, left(error, 300) FROM agent_runs WHERE video_id = '<id>' ORDER BY started_at;
-- open alerts
SELECT created_at, level, kind, message FROM alerts WHERE acknowledged_at IS NULL ORDER BY created_at;
-- held posts
SELECT video_id, platform, mode, status, status_reason, slot_at, last_error FROM publications WHERE status = 'held';
```

The packaging failure in this guide was found with the second query: `no recording at …/fixtures/agents/packager/en_India_s_satellite_internet_launch_Would_this_change_how_y-4dff7ae24d.json and no offline answer`.

Postgres: `docker compose exec postgres psql -U studio studio`. The same SQL works.

## Object storage

With `S3_ENDPOINT`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` all set, files go to S3 bucket `S3_BUCKET` (default `studio`; the app creates it on first use). Otherwise to `.studio/objects/`. Local MinIO's console is http://localhost:9001 (user `studio`, password `studio-local-secret`).

| Key | Holds |
| --- | --- |
| `videos/<videoId>/production/<revision>/<9x16\|16x9>/video.mp4` | The finished render per aspect. After a frame-check repair the revision path gets an extra `<repairEventId>/` level. |
| `videos/<videoId>/production/<revision>/<aspect>/scene-<n>.png` | One still per scene (for the frame check and the reviewer) |
| `<videoId>/covers/<i>-<sha256>.png` | The three thumbnails. No `videos/` prefix. |
| `voice/tracks/<sha256>.wav` | A full voice track |
| `voice/lines/v1/<sha256>.json` | Cached voice per line, reused across videos |

`produce` prints the local paths of the two MP4s when storage is the local disk.

## The `.studio` folder

Git-ignored. Holds only local state:

| Path | What |
| --- | --- |
| `.studio/pglite/` | The embedded database |
| `.studio/objects/` | Local object storage (above) |
| `.studio/scenes/` | Render cache: one `.mp4` and one `.png` per finished scene, named by a hash of everything that affects it. This is what lets a failed render resume. Safe to delete; the next render redoes the work. One produced video left 34 of each. |

## The `brain` folder

Markdown notes, tracked in git.

| Path | What | Written by |
| --- | --- | --- |
| `brain/controller/` | `rules`, `sensitive-topics`, `styles`, `review-rubric`: rules for every brand | Us |
| `brain/<slug>/` | `index`, `context`, `niche`, `competitors`, `how-we-make-videos`, `topics-covered`, `lessons`, `tasks` | Us; in live mode the learning stage appends to `topics-covered.md` and `lessons.md` |
| `brain/<slug>/reports/<YYYY-Www>.md` | Weekly reports in live mode | `pnpm studio report`, learning |
| `brain/<slug>/dry_run/` | `topics-covered.md`, `lessons.md` and `reports/` from dry runs | Learning, `pnpm studio report` |

The brain path is fixed to the repo's `brain/`, whatever directory you run from. `brain/<slug>/dry_run/` is **not** git-ignored: after `pnpm studio report --brand demo`, `git status` shows `?? brain/demo/dry_run/`. Do not commit it.

Agents load only the top-level notes of `brain/controller/` and `brain/<slug>/`, so dry-run notes and reports never reach a prompt. Which notes each role reads is `ROLE_NOTES` in `packages/agents/src/brain/brain.ts`.

## Logs

- Commands write their output to stdout and logs to stderr as one JSON object per line, redacted. Only warnings and errors are shown unless you pass `--verbose`. Logs are sparse; `research --verbose` on an already-run day printed none.
- The worker logs to stderr the same way.
- There are no log files. Persisted records are `video_events`, `agent_runs`, `alerts`, `scout_polls` and `publications.last_error`.

## Reset

Embedded, everything local (videos, decisions, accounts, the render cache):

```bash
rm -rf .studio
rm -rf brain/demo/dry_run
```

The next command recreates the database, migrates and seeds the demo brand. To keep finished scene renders, delete only `.studio/pglite` and `.studio/objects`.

Compose stack: `pnpm stack:down` keeps the data in Docker volumes. `docker compose down -v` deletes Postgres, MinIO and Temporal data. Then `pnpm stack:up` and `pnpm db:migrate`.

## Back up

Embedded: stop every Studio process (CLI, dashboard, worker), then copy the folder: `cp -R .studio ../studio-backup-$(date +%F)`. A copy taken while a process is writing may be unusable.

Postgres (not run for this guide): `docker compose exec postgres pg_dump -U studio studio > studio-$(date +%F).sql`, plus the MinIO data and `VAULT_KEY`. Without `VAULT_KEY` a restored database's account tokens cannot be read.

Always back up `.env` (and `VAULT_KEY` in particular) somewhere outside the repo.
