# Where the data lives

Four places hold state: the database (embedded PGlite in `.studio/pglite`, or Postgres), object storage (`.studio/objects`, or S3), the render cache (`.studio/scenes`), and notes under `brain/` and `.studio/brain/`. Logs are thin; the database tables are the real record.
To find out what happened to a video, read `video_events` for it, then `agent_runs`, then `alerts`.

## The database

With `DATABASE_URL` empty, the default is embedded PGlite in `.studio/pglite`, relative to the directory you run from (the dashboard uses `<repo>/.studio/pglite`). With `DATABASE_URL` set it uses that Postgres (the compose one is `postgres://studio:studio@localhost:5432/studio`). The CLI runtime, worker and dashboard apply migrations. The dashboard seeds only an empty embedded installation. `STUDIO_EMBEDDED_DIR` and `STUDIO_OBJECT_DIR` override their local paths. The standalone migration script reads `DATABASE_URL` and uses the default embedded path when it is empty.

A process claims `.studio/pglite.lock` for the life of the embedded connection. A second opener is refused. A later opener can reclaim a dead process’s lock. Stop the owner before inspecting or copying the database.

### Tables that matter

| Table | One row per | Look here for |
| --- | --- | --- |
| `videos` | video | `state`, `held_from`, `hold_reason`, `state_detail` (the last reason in words), `rework_count`, `origin` (`generated` or `footage`), `flagged`, `sensitive`, `priority`, `freshness_deadline`, `review_on_file` |
| `video_events` | state change (append-only) | The full history: `event`, `from_state`, `to_state`, `actor` (stage or `operator`), `detail`, `at` |
| `video_progress` | video | The current activity line shown on Today |
| `artifacts` | versioned output | `kind` (`brief`, `script`, `scene_plan`, `voice`, `captions`, `render`, `frame_check`, `thumbnail`, `package`, and more for films and your own footage, all listed in `packages/core/src/artifacts.ts`), `variant` (for example the aspect), `version`, `content` (json), `storage_key` |
| `reviews` | review attempt | `scores` per check, `min_score`, `verdict`, `send_back_to`, `summary`, `reviewer` (`fixture`, the model that gave the accepted answer, or `operator` for our sign-off), `package_artifact_id` |
| `review_assessments` | reviewer answer | Checkpoint so a retry does not ask the reviewer twice |
| `candidates` | researched item | Scores (`outlier_score`, `velocity`, `fit`, `novelty`, `score`), `verdict`, `verdict_reason`, `embedding` |
| `research_runs` | brand and day | `status` and the stored `result` that a second run prints |
| `scout_polls` | source poll | Fetched, new, refreshed, duplicate counts and how it ended (Autopilot) |
| `scout_breakers` | brand and source | Circuit breaker failures and `retry_at` |
| `topic_locks` | topic | Which brand holds a topic, until when |
| `agent_runs` | agent attempt | `role`, `mode`, `model`, `status` (`ok`, `schema_error`, `error`, `over_budget`), `error`, tokens (with `cached_input_tokens`), cost, duration, redacted `input` and `output` |
| `publications` | video and platform | `status`, `status_reason`, `slot_at`, `slot_reason`, `mode`, `platform_post_id`, `platform_url`, `attempts`, `last_error`, `confirmed_at`, `idempotency_key` |
| `publishing_waits` | waiting video | What a publishing workflow is waiting for |
| `accounts` | brand and platform and mode | `status`, `status_reason`, `token_ciphertext` (sealed), token dates, `scopes`, `health`, `last_health_check_at` |
| `quota_ledger` | quota spend (append-only) | YouTube units and uploads per project per Pacific day; Instagram posts per account |
| `metrics` | publication and checkpoint | `stats` at `24h`, `72h`, `7d` |
| `lessons` | lesson | `statement`, `evidence` (10 or more video ids), `status`, `mode` |
| `learning_experiments`, `performance_runs` | experiment, analyst run | Learning state |
| `alerts` | incident | `level`, `kind` (for example `account_paused`, `publication_unknown`, `research_stopped`), `message`, `acknowledged_at` |
| `system_flags` | workspace and key | `publishing_paused` (the kill switch) |
| `service_flags` | key | `publisher_heartbeat:<mode>` |
| `workspaces`, `memberships` | workspace, or user in a workspace | One local workspace exists. Most tables carry a `workspace_id`, and row-level security keeps workspaces apart. |
| `brands`, `styles`, `brand_styles` | | See [brands.md](brands.md) |
| `scout_reads`, `view_history` | reading or observation | Source history and view samples |
| `research_windows` | quota bucket | Research retry time |
| `research_daily` (view) | brand, day, source and tier | Totals from `scout_polls`, including origin, duplicates and watched count. The polls hold format cards and watch attempts. |
| `delivery_holds` (view) | video with held publications | Comma-separated summary of held platforms and reasons even after a peer reaches measurement |
| `daily_videos` | admitted video | Local research day, original capacity and whether a place was claimed |
| `media_owners` | media digest | Brand ownership across video IDs |
| `variant_tests` | publication experiment | Mode, variants and windows. Only reviewed cover comparisons can start. |
| `schema_migrations` | applied migration | |

A trigger refuses any direct change to a video's state columns; see [how-it-works.md](how-it-works.md#the-12-states). `video_events`, `reviews` and `quota_ledger` refuse updates and deletes. Reviews record `mode` and `reviewer_kind`. Check `artifacts.invalidated` and the package version before trusting old evidence.

On `publications`, compare `published_at` with the current clock before interpreting results. Check `private_id`, `cover_set`, `lookup_required`, `preparing`, `media_digest` and `cover_digest` before investigating a partial send. `slot_kind` classifies the booking, while `slot_rule` and `slot_sample` record the choice. `brands.use_result_slots` controls timing advice. On `alerts` distinguish delivery claim, delivery and operator acknowledgement.

### Inspecting

The following read-only checks ran after stopping other processes. Replace the ID with one from your inbox. Agent errors only cover agent calls.

```bash
node --import tsx --input-type=module -e 'import { openEmbedded } from "./packages/db/src/client.ts"; const db = await openEmbedded(".studio/pglite"); console.table((await db.query(process.argv[1])).rows); await db.close();' "SELECT state, hold_reason, count(*) FROM videos GROUP BY 1,2"
```

Exit 0.

```text
┌─────────┬───────────────┬────────────────┬───────┐
│ (index) │ state         │ hold_reason    │ count │
├─────────┼───────────────┼────────────────┼───────┤
│ 0       │ 'failed'      │ null           │ 6     │
│ 1       │ 'needs_human' │ 'stage_failed' │ 4     │
└─────────┴───────────────┴────────────────┴───────┘
```

```bash
node --import tsx --input-type=module -e 'import { openEmbedded } from "./packages/db/src/client.ts"; const db = await openEmbedded(".studio/pglite"); console.table((await db.query(process.argv[1])).rows); await db.close();' "SELECT at, actor, event, from_state, to_state, left(detail, 120) FROM video_events WHERE video_id = 'a9f2a947-7069-424e-914b-b7e8e7b70862' ORDER BY id;"
```

Exit 0.

```text
┌─────────┬──────────────────────────┬───────────────────┬────────────────────────────────────────────────────┬───────────────┬───────────────┬────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ (index) │ at                       │ actor             │ event                                              │ from_state    │ to_state      │ left                                                                                                                       │
├─────────┼──────────────────────────┼───────────────────┼────────────────────────────────────────────────────┼───────────────┼───────────────┼────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 6       │ 2026-12-21T12:45:43.326Z │ 'operator'        │ { to: 'planned', type: 'human_released' }          │ 'needs_human' │ 'planned'     │ null                                                                                                                       │
│ 7       │ 2026-12-21T12:45:54.875Z │ 'producer'        │ { type: 'escalated', reason: 'stage_failed' }      │ 'planned'     │ 'needs_human' │ 'Voicing the script failed after retries. '                                                                                │
└─────────┴──────────────────────────┴───────────────────┴────────────────────────────────────────────────────┴───────────────┴───────────────┴────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```bash
node --import tsx --input-type=module -e 'import { openEmbedded } from "./packages/db/src/client.ts"; const db = await openEmbedded(".studio/pglite"); console.table((await db.query(process.argv[1])).rows); await db.close();' "SELECT started_at, role, status, left(error, 300) FROM agent_runs WHERE video_id = 'a9f2a947-7069-424e-914b-b7e8e7b70862' ORDER BY started_at;"
```

Exit 0.

```text
┌─────────┬──────────────────────────┬─────────────────┬────────┬──────┐
│ (index) │ started_at               │ role            │ status │ left │
├─────────┼──────────────────────────┼─────────────────┼────────┼──────┤
│ 0       │ 2026-12-21T12:45:05.320Z │ 'analyst'       │ 'ok'   │ null │
│ 1       │ 2026-12-21T12:45:05.523Z │ 'writer'        │ 'ok'   │ null │
│ 2       │ 2026-12-21T12:45:05.600Z │ 'scene_planner' │ 'ok'   │ null │
└─────────┴──────────────────────────┴─────────────────┴────────┴──────┘
```

```bash
node --import tsx --input-type=module -e 'import { openEmbedded } from "./packages/db/src/client.ts"; const db = await openEmbedded(".studio/pglite"); console.table((await db.query(process.argv[1])).rows); await db.close();' "SELECT created_at, level, kind, message FROM alerts WHERE acknowledged_at IS NULL ORDER BY created_at;"
```

Exit 0.

```text
┌─────────┐
│ (index) │
├─────────┤
└─────────┘
```

```bash
node --import tsx --input-type=module -e 'import { openEmbedded } from "./packages/db/src/client.ts"; const db = await openEmbedded(".studio/pglite"); console.table((await db.query(process.argv[1])).rows); await db.close();' "SELECT video_id, platform, mode, status, status_reason, slot_at, last_error FROM publications WHERE status = 'held';"
```

Exit 0.

```text
┌─────────┐
│ (index) │
├─────────┤
└─────────┘
```

## Object storage

With `S3_ENDPOINT`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` all set, files go to S3 bucket `S3_BUCKET` (default `studio`; the app creates it on first use). Otherwise to `.studio/objects/`. Local MinIO's console is http://localhost:9001 (user `studio`, password `studio-local-secret`).

| Key | Holds |
| --- | --- |
| `videos/<videoId>/production/<revision>/<9x16\|16x9>/video.mp4` | The finished render per aspect. After a frame-check repair the revision path gets an extra `<repairEventId>/` level. |
| `footage/<brandId>/<sha256>/` | A clip brought with `pnpm studio edit`: the original and its normalised copy |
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
| `.studio/collectors/` | Installed model, browser, virtual environment and frame reader |
| `.studio/scenes/` | Render cache: one `.mp4` and one `.png` per finished scene, named by a hash of everything that affects it. This is what lets a failed render resume. A short’s finished scenes are kept, so a repair draws only what changed. A scene no render has used for 7 days is deleted when the next render starts. A film’s scenes are deleted once it passes its frame check. Removing the cache forces a fresh render. |
| `.studio/clips/`, `.studio/shorts/`, `.studio/podcasts/` | The copies and edits made on Your clip, Shorts and Podcast |
| `.studio/kokoro/`, `.studio/models/` | The Kokoro voice model, and a place for the speech model footage needs |
| `.studio/providers.json` | Agent provider instances and routes, without keys |

## The `brain` folder

Shared and live notes are in the repository. Simulated output is ignored.

| Path | What | Written by |
| --- | --- | --- |
| `brain/controller/` | `rules`, `sensitive-topics`, `styles`, `review-rubric`: rules for every brand | Us |
| `brain/<slug>/` | `index`, `context`, `niche`, `competitors`, `how-we-make-videos`, `topics-covered`, `lessons`, `tasks` | Us; in live mode the learning stage appends to `topics-covered.md` and `lessons.md` |
| `brain/<slug>/reports/<YYYY-Www>.md` | Weekly reports in live mode | Report command and learning |
| `.studio/brain/<slug>/dry_run/` | `topics-covered.md`, `lessons.md` and `reports/` from dry runs | Learning and the report command |

Agents load only the top-level notes of `brain/controller/` and `brain/<slug>/`, so dry-run notes and reports never reach a prompt. Which notes each role reads is `ROLE_NOTES` in `packages/agents/src/brain/brain.ts`.

## Logs

- Commands write their output to stdout and logs to stderr as one JSON object per line, redacted. Only warnings and errors are shown unless you pass `--verbose`. Logs are sparse; `research --verbose` on an already-run day printed none.
- The worker logs to stderr the same way.
- There are no log files. Persisted records are `video_events`, `agent_runs`, `alerts`, `scout_polls` and `publications.last_error`.

## Back up and reset

Stop writers. Copy the embedded directory together with local media and notes. Store the environment file, active and previous vault keys separately from the repository. For Postgres, back up the database, object bucket and notes together. A database dump contains references to media.

```bash
cp -R .studio ../studio-backup-$(date +%F)
```

Exit 0. No output.

To start over without deleting work, use a separate checkout with no `.env` or `.studio`. The next CLI operation migrates and seeds it. Removing `.studio` loses the embedded database, local objects, scene cache, clips, shorts, podcasts, downloaded models, provider settings, collectors and dry-run notes. Stopping Compose normally preserves volumes. Volume deletion and restoring a backup were not run for this guide.
