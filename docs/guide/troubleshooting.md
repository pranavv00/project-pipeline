# Troubleshooting

Failures we hit while using the product, then failures the code handles that we have not hit. Each with symptom, cause and fix.
First moves for anything unknown: `pnpm studio kill-switch on` if publishing might be involved, `pnpm studio inbox`, then the queries in [data.md](data.md#inspecting).

## Failures we hit

### Unable to build a valid package

Symptom:

```text
$ pnpm studio review --video 7878d429-2059-4766-992d-e3c520ebc296
HELD — stage_failed (needs_human) — Unable to build a valid package.
```

and in `run-day`: `packaging — stage_failed — Unable to build a valid package.` (with exit code 0). The inbox shows `rendered / stage_failed`. Runs in about one second.

Cause: offline, the packager answers only from recordings in `packages/agents/fixtures/agents/packager/`, and there are recordings only for the `review-demo` Kestrel case. It has no offline fallback. `agent_runs` shows:

```text
role: packager  mode: fixture  status: error
error: no recording at …/packages/agents/fixtures/agents/packager/en_India_s_satellite_internet_launch_Would_this_change_how_y-4dff7ae24d.json and no offline answer
```

Fix: none from the CLI. Releasing to `rendered` and reviewing again fails the same way. It needs either recorded packager answers for the demo topics plus an offline packager, or `AGENT_MODE=live` (never run). `docs/briefs/y2-demo-answers.md` describes the fix; it is not on this revision. Even then, the reviewer has the same gap and also cannot read real sources (next item).

### Missing evidence for <url>

Not hit (packaging stops first), but certain from the code: the reviewer reads every cited source page through `offlineSources` (`packages/workflows/src/review/checks.ts`), which knows only `https://kestrel.example/release`. Any other URL holds the video `packaged / reviewer_unsure` with "Missing evidence for <url>", before the reviewer agent is called, in both agent modes. It cannot be approved because no review was stored. Needs code: a real page reader passed to the review activities.

### Render failed after retries

Symptom, after 6 min 40 s:

```text
$ pnpm studio produce --brand demo --video 7878d429-2059-4766-992d-e3c520ebc296
Video 7878d429-2059-4766-992d-e3c520ebc296
Script written
Scenes planned
Voice and captions ready
7878d429-2059-4766-992d-e3c520ebc296 needs_human — Rendering failed after retries. Error: Visited "http://localhost:3005/index.html" but got no response.
```

Inbox: `planned / stage_failed`.

Cause: Remotion's local bundle server did not answer the browser in time. At that moment several other Remotion renders and headless Chromes from other worktrees were running on the machine. 34 of the scenes had finished and were cached.

Fix:

```bash
pnpm studio release <id> --to planned
pnpm studio produce --brand demo --video <id>
```

The second run reused the cached scenes and finished in 2 min 25 s. If it keeps failing: check what else is rendering (`ps aux | grep -i chrome-headless`), make sure Google Chrome is installed or set `REMOTION_BROWSER_EXECUTABLE`, and run with `--verbose`. Each render step has a 180 s limit; a hung renderer is killed and the failure is recorded the same way.

### CLI and dashboard disagree

Symptom: a change made in the CLI does not show on the dashboard (or the reverse), with no error anywhere.

```text
$ pnpm studio kill-switch on          # with the dashboard running
Kill switch on. Publishing paused.
```

The dashboard header still offered **Pause all publishing** after a refresh.

Cause: on the embedded database each process loads its own copy of `.studio/pglite`. Nothing stops two processes opening it, and their writes do not see each other; one can overwrite the other's.

Fix: stop the dashboard before running CLI commands that change anything, then start it again. For both at once, use Postgres (`pnpm stack:up`, `.env`, `pnpm db:migrate`). If they have already diverged, stop both; the last one to write its files wins. Check the state you care about with `pnpm studio inbox` and `kill-switch status` after restarting.

### Dashboard will not start with another port

Symptom:

```text
$ pnpm --filter @studio/dashboard dev -- -p 3110
Invalid project directory provided, no such directory: …/apps/dashboard/-p
```

Cause: with pnpm 12 the `--` is passed through to Next.js as a directory.

Fix: `pnpm --filter @studio/dashboard dev -p 3110`. The dashboard's own README still shows the `--` form.

### `git status` shows `brain/demo/dry_run/`

Cause: `pnpm studio report` and the learning stage write dry-run notes and reports into the tracked `brain/` folder, which does not ignore `dry_run/`.

Fix: do not commit it; `rm -rf brain/demo/dry_run` if you want a clean tree.

### `.env not found. Continuing without it.`

Printed first by every command when there is no `.env`. It is Node's `--env-file-if-exists` notice. Harmless; it means the offline defaults are in use.

### Invalid PUBLISH_MODE

Symptom: every command fails at startup:

```text
$ PUBLISH_MODE=" live" pnpm studio kill-switch status
[
  {
    "code": "invalid_value",
    "values": [ "dry_run", "live" ],
    "path": [ "PUBLISH_MODE" ],
    "message": "Invalid option: expected one of \"dry_run\"|\"live\""
  }
```

Cause: only the exact words `dry_run` and `live` (or empty) are accepted. Padded values are refused on purpose, never guessed.

Fix: correct `.env`. `AGENT_MODE` and `SOURCES_MODE` fail the same way on a bad value.

### Release unavailable

Symptom: `approve` or `release` prints `Release unavailable. Check the current review and inbox targets.` and exits 1.

Cause: the decision is not allowed for this hold. We hit it with `approve` on a video held after a packaging failure (no review on file) and with `release --to reviewed` on the same video.

Fix: run `pnpm studio inbox`; the second line of each video lists exactly what is allowed.

## Failures handled in the code that we have not hit

| Symptom | Cause | Fix |
| --- | --- | --- |
| Inbox: `packaged / reviewer_unavailable`, no approve offered | Reviewer agent unreachable, or `PUBLISH_MODE=live` with `AGENT_MODE=fixture` ("Live publishing requires an independent live review.") | Fix the agent setup; `release <id> --to packaged` to review again. Approval is never allowed. |
| Inbox: `<state> / budget_exceeded` | The video used its 600,000 tokens or 30 minutes of agent time | Look at `agent_runs` for the role that spent it. Release to retry or reject. |
| Alert `research_stopped`; research prints a stop | The analyst or editor ran out of brand-day budget (1,500,000 tokens a UTC day) or could not answer | Wait for the next UTC day or reject spare ideas |
| Autopilot: a source "Unavailable", no new items | That source failed 3 times; its circuit breaker is open for 15 minutes | Nothing; it tries once after the cooldown. Check `scout_breakers` and `scout_polls.error_category`. |
| `planned / stage_failed` "Frame check failed after two repairs" | The frame check found layout problems twice | Look at the scene stills under `videos/<id>/production/…`; release to `scripted` or reject |
| Inbox: `<id>  live youtube  auth  Reconnect account` | Token refused; the account is paused, an alert raised; the other platform continues | Reconnect on Accounts |
| Inbox: `… unknown  Inspect channel before any retry` | An upload timed out and the search for its `[ref]` marker was inconclusive | Look at the channel by hand. Never force a re-upload. |
| Inbox: `… scheduled  quota or rate limit  <time>` | Quota or rate limit; moved to the next free slot | Nothing, unless it repeats daily |
| Inbox: `… preflight  Check media format and size` | The file failed codec, size, duration or aspect checks. In live mode also any Instagram media URL that is not HTTPS. | Check the render with `ffprobe`; check S3 is served over HTTPS |
| Inbox: `scheduled / stale_topic` | Freshness deadline passed before the slot | Reject, usually |
| Inbox: `scheduled / publish_unconfirmed` | Not confirmed public 15 minutes after the slot. On an unaudited Google project every YouTube upload stays private. | Check the channel; complete the YouTube audit; release to `scheduled` re-checks without re-uploading |
| `VAULT_KEY must be 32 bytes encoded as base64` | Missing or malformed key when the live publisher starts | `openssl rand -base64 32`; never change it once accounts are connected |
| Account paused by the health check | Token expired, 60 or more days old, missing permissions, or quota | Reconnect |
| Every command fails with `Expected fake or voyage with VOYAGE_API_KEY` | `EMBEDDINGS_PROVIDER=voyage` without a key | Set the key or the provider back to `fake` |
| `FFmpeg and ffprobe are required. Install with brew install ffmpeg or sudo apt install ffmpeg.` | FFmpeg not on the PATH | `brew install ffmpeg` |
| `Install Chrome or set REMOTION_BROWSER_EXECUTABLE to a local headless shell` | No browser for Remotion | Install Google Chrome, or run `pnpm test:render` once to cache the headless shell |
| Dashboard shows "Studio unavailable" | The database could not be opened | Check `DATABASE_URL`, that Postgres is up, or that `.studio/pglite` exists and is not corrupt; **Try again** |
| Every command and the dashboard fail on a zod error about the brand profile | A hand-edited `brands.profile` or `styles.spec` no longer fits its schema | Fix the json with SQL (see [brands.md](brands.md)) |
| Controller: "No heartbeat recorded" | `pnpm worker` is not running in this mode | Start the worker (needs Postgres and Temporal) |
