# The dashboard

Six screens on the same database as the CLI: Today, Autopilot, Brain, Styles, Controller, Accounts. Decisions, the kill switch and autonomy go through the same functions as `pnpm studio approve|reject|release|kill-switch|autonomy`.
It has no login and listens on 127.0.0.1 only. Keep it on our own machine.

## Starting and stopping

```bash
pnpm --filter @studio/dashboard dev -p 3100     # development server, http://127.0.0.1:3100
pnpm --filter @studio/dashboard build           # production build (not run for this guide)
pnpm --filter @studio/dashboard start -p 3100   # production server (not run for this guide)
```

Without `-p` it uses port 3000. Do not put `--` before `-p`: `dev -- -p 3100` fails with `Invalid project directory provided, no such directory: …/apps/dashboard/-p`. Stop it with Ctrl-C.

On first request it runs the migrations and, on an empty embedded database, seeds the demo brand. The first page load took about 7 s on our machine (compiling); later ones under 0.2 s.

**Database.** With no `DATABASE_URL` it opens `<repo>/.studio/pglite` (or `STUDIO_EMBEDDED_DIR`). The embedded database is meant for one process at a time, and nothing enforces that: while the dashboard was running, `pnpm studio kill-switch on` succeeded, yet the dashboard kept showing publishing as enabled. Each process had its own copy. Stop the dashboard before CLI commands that write, or run both on Postgres (`pnpm stack:up`, `.env` from `.env.example`, `pnpm db:migrate`). The dashboard loads the repo-root `.env` itself.

**Media.** Thumbnails and render previews are served from `/media/<artifact id>` out of `<repo>/.studio/objects` (or `STUDIO_OBJECT_DIR`, or S3 when configured).

If the database cannot be opened, every screen shows "Studio unavailable / Could not confirm current data or publishing status." with **Try again**.

## On every screen

- Navigation to the six screens. `/` is Today. Any other path is a 404.
- **DRY RUN** or **LIVE**: `PUBLISH_MODE`.
- **Pause all publishing** / **Resume publishing**: the kill switch (`system_flags.publishing_paused`). A banner "Publishing paused for all brands" while paused.
- Brand filter (**Apply**): narrows every screen; kept in the URL as `?brand=`.
- "As of <time> · <timezone>" and **Refresh**. Pages do not refresh themselves.
- Today and Controller also show "Open alerts · all brands": unacknowledged rows in `alerts` (account paused, publication held, research stopped, learning stopped).

## Today

The daily board across brands.

- **Heading**: the date in the brand's timezone (Asia/Kolkata for the demo).
- **Totals line**: "<n> ideas · <n> need you · <n> being made · <n> scheduled · <n> videos with <n> confirmed platform posts today." Counts of the cards in each lane; the last two count videos and confirmed publications separately, so a YouTube success beside an Instagram hold stays visible.
- **Slots strip**: per brand and platform, each posting slot from the brand profile over the next 8 days, as "HH:MM · status". The status is the booked publication's status, otherwise "Unfilled" (time passed), "Paused" (kill switch or brand paused), "Open" (account active), the account's status, or "Disconnected" (no account yet).
- **Lanes**:
  - *Ideas*: videos in `candidate` not held.
  - *Being made*: videos between `approved` and `reviewed`; shows the current activity from `video_progress` and its age.
  - *Needs you*: videos in `needs_human`, and any video with a held or failed publication.
  - *Scheduled*: videos in `scheduled`.
  - *Posted today*: videos with a post confirmed today.
- **Each card**: brand and age since last change; topic; thumbnail; source, outlier score (`167.0×` = views over the channel's median at that age) and velocity (views per hour); hold reason; the detail, or the editor's reason; "Fresh until <time>" (the freshness deadline, warning when passed); for scheduled cards "Review on file" or "Check review evidence"; one line per publication with status, time, reason and a link to the post; **Preview video** (the render); for held cards the review attempts with each score out of 5 and its reason, scores under 4 marked.
- **Buttons on held cards**: **Approve topic** or **Approve video** when allowed; otherwise **Retry <stage>** for the held-from stage; **Reject…** with a required reason; **Other actions** for the other release targets. With none allowed: "No release available for this hold. Reject it, or read the reason above."

A decision moves the card at once and shows "Saving…"; the status line then says "Saved · <topic>" or the server's refusal. If the card changed since the page loaded (a newer event or package), nothing happens and it says "This card changed since you opened it. Refresh to read the current hold and package."

What we saw with the four demo topics held and one packaging failure:

```text
0 ideas · 4 need you · 0 being made · 0 scheduled · 0 videos with 0 confirmed platform posts today.
Tech in 24  Asia/Kolkata  youtube 18:30 · Disconnected   instagram 21:00 · Disconnected
Needs you 4
  Tech in 24 · 8m ago  India’s satellite internet launch and network coverage
  youtube channel · 167.0×  awaiting approval
  Fresh until 22 Dec, 04:10   Approve topic   Reject…   Other actions: Retry editor
  …
  Tech in 24 · 8m ago  India’s rules for app stores explained
  reddit  stage failed  Unable to build a valid package.
  Preview video   Retry packager   Reject…   Other actions: Return to producer, scene planner, writer, editor
```

"Ideas 0" is right: topics held for our approval sit in Needs you, not Ideas.

## Autopilot

What research did today.

- "Source configuration · fixture|live": `SOURCES_MODE`.
- Per brand: "Research done", or "has not run today" with the command to run.
- **Source cards**, one per source kind, from the latest `scout_polls` row: "<n> read", "<n> new · <n> refreshed", a status ("New items", "No new items", "Unavailable", "Not configured", "No successful check today"), and "Last success · <age>".
- **Ideas · all dates (<n>)**: every row in `candidates` with first seen, source, headline, score (0 to 100), verdict with the video's state, and reason. Ideas the editor never ruled on show "pending · No reason recorded".

We saw 10, 2, 20, 2, 10 and 2 read for the six sources and 46 ideas, matching the CLI.

## Brain

Learning first, then the notes.

- **What we learned**, per brand: "Simulated · dry run" or "Live"; counts of lessons, open experiments, measured posts; the latest report week. In dry run a note says every figure comes from fake platforms.
  - *Lessons*: active live lessons, or dry-run (retired) ones in dry run. Empty: "None yet. A lesson needs ten measured videos of evidence."
  - *Posting-time advice*: per platform from 7-day readings; needs 10 videos per time band, otherwise "Keep configured slots."
  - *Experiments*: `learning_experiments`, up to 5.
  - *Weekly report*: the newest file under `brain/<slug>/[dry_run/]reports/`, shown in full.
  - *Measurements*: up to 30 confirmed posts with views, likes and comments at 24 h, 72 h and 7 d from `metrics`. Empty: "No confirmed posts yet. Readings start 24 hours after a post goes public."
- **Notes**: every markdown note under `brain/` (13 today), as a graph with the controller notes in the middle or as a plain list. Search, Tab and Enter, arrow keys between nodes. Opening a note shows its markdown, its links, and "Recent decisions using this note": up to 10 `agent_runs` whose prompt included it (times always shown in IST).

## Styles

Each style in `styles`: adopting brands, format (short or long), name and description; a live Remotion preview with fictional figures ("Sample preview · fictional figures"); aspects, length range, caption style, pacing; beats with their share of the runtime and the title pattern; the components the scene planner may use; and "Live results · 30 days" (mean views per brand, platform, style version and checkpoint, from confirmed live posts only). Dry-run posts never appear there: "No measured live posts."

## Controller

Health first, then the approval queue.

- "Publisher heartbeat · <age>" from `system_flags.publisher_heartbeat:<mode>`, written by the worker's dispatch every minute. Warning when missing ("No heartbeat recorded. The publisher has not ticked in this mode yet.") or older than 15 minutes. Without `pnpm worker` running it is always missing.
- Per brand: autonomy select and **Save**; a table per platform:
  - *Connection*: "Fake connected", "Connected", the account status and reason, or "Disconnected"; **Open Accounts** when not active.
  - *Last check*: last health check, warning when missing or older than 6 hours.
  - *Last confirmed*: last post confirmed public.
  - *Today / target*: posts confirmed today over today's slots.
  - *Next slot*: time and status, or "Unbooked".
  - *Quota used*: YouTube "Project uploads x / 100" and "Units x / 10000" for the Pacific day; Instagram "Posts · 24h x / 50" (or the limit the API reported). From `quota_ledger`; dry-run spending is counted separately.
- **Approval queue · <n>**: the held cards, each with the review of the current package, "Topic decision. The video is not made yet, so there is no review to read.", or "No completed review for this package." Earlier attempts under "Other attempts". Empty: "No decisions waiting."

## Accounts

Connect, reconnect and pause each brand's two accounts.

- In dry run: "Dry run connects fake accounts only. No OAuth, real token or upload." Each row has **Connect fake** (or **Resume fake**) and "To connect a real account", which lists the settings still missing, for example: `Needs PUBLISH_MODE=live, GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REDIRECT_URI, VAULT_KEY (32 random bytes, base64).`
- In live mode: **Connect via Google** or **Connect via Instagram** (**Reconnect via …** when one exists). The link is valid for 10 minutes in this browser only, and is lost if the server restarts.
- **Pause** on an active account: status `paused`, "Paused by operator", a critical alert.
- Columns: connection, last check, token age and expiry ("No token" in dry run), quota.
- After OAuth the page shows the outcome: connected, expired, declined, taken (channel already on another brand), different (a different channel than this brand's), configuration, failed or forbidden.

## What we have not checked

We fetched all six screens with curl and read their text. We did not click any button in a browser: approve, reject, kill switch, autonomy, Connect fake and Pause from the dashboard are covered by the dashboard tests (`apps/dashboard/test/`) but were not exercised for this guide. Live OAuth has never run.
