# Studio operator dashboard

The operator's console for Studio: six screens on the live database, the same decisions as the CLI, and the place to connect each brand's YouTube channel and Instagram account. It listens on 127.0.0.1 and serves a single operator.

## Start it

From the repository root, with dependencies installed:

```sh
pnpm studio demo-world                     # six simulated brands with matching covers and videos
pnpm --filter @studio/dashboard build
pnpm --filter @studio/dashboard start      # http://127.0.0.1:3000
# or, while editing the code:
pnpm --filter @studio/dashboard dev
```

Use `-p 3100` with start or dev to change the port. For faster development use `pnpm studio demo-world --no-render` to load the bundled media. The screenshot runner uses the same world. With the production build running on port 3000, run

```sh
pnpm --filter @studio/dashboard screens --base http://127.0.0.1:3000 --only today,styles,today-phone,styles-phone
pnpm --filter @studio/dashboard budget --base http://127.0.0.1:3000
```

## Operator access

Only `localhost` and `127.0.0.1` on the server port are accepted by default. Set `DASHBOARD_ALLOWED_HOSTS` in the repository `.env` to additional comma-separated Host values, including non-default ports. Use HTTPS for remote access and preserve Host and the original protocol at the reverse proxy. Every write requires a matching Origin.

Set `DASHBOARD_PASSPHRASE` to a long, unique secret in `.env` and restart. It is mandatory for live mode and for any additional hosts. Setting it also protects the local dry run. The HttpOnly, SameSite=Strict operator cookie expires after eight hours. Sign out in the sidebar to revoke it immediately. Sessions belong to this server process and end on restart. Failed sign-ins are limited to one attempt per second across the console.

**Which database.** With no `DATABASE_URL` the dashboard and the CLI share the embedded database in `.studio/pglite`. The embedded database allows one process at a time, so run CLI commands first and then start the dashboard (or stop the dashboard to run one). On first start the dashboard migrates it and seeds the demo brand, Tech in 24. To run the CLI and the dashboard side by side, use the compose Postgres: `pnpm stack:up`, copy `.env.example` to `.env`, run `pnpm db:migrate`. Both read the repository `.env`.

**Mode.** `PUBLISH_MODE` defaults to `dry_run`: fake platforms, fake accounts, nothing uploaded. Every screen shows DRY RUN or LIVE in the header, next to the kill switch.

## The six screens

| Route               | What it is for                                                                                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/today` (also `/`) | Today's board across brands: Ideas, Being made, Needs you, Scheduled, Posted today, and each brand's posting slots. Approve or reject held work here.                                           |
| `/autopilot`        | Today's research per source (read, new, refreshed, last success) and every idea with its verdict and reason.                                                                                    |
| `/brain`            | What learning stored (lessons, posting-time advice, experiments, the weekly report, 24 h / 72 h / 7 day readings), then the notes graph. Open a note to read it and see decisions that used it. |
| `/styles`           | Each format with its spec, components, a sample preview and live results by style version.                                                                                                      |
| `/controller`       | Channel health first (connection, last check, last confirmed post, next slot, quota), autonomy per brand, then the approval queue with review scores and reasons.                               |
| `/accounts`         | Connect, reconnect and pause each brand's YouTube channel and Instagram account. Token age and quota.                                                                                           |

Pick a brand in the header to narrow every screen to it; the choice stays in the URL.

## Decisions

Approve, reject and release go through `decideVideo` and `operatorActions` in `packages/workflows/src/publishing/operator.ts`, the same functions as `pnpm studio approve | reject | release | inbox`. A dashboard decision writes the same rows: an operator sign-off review against the reviewed package, an `operator` event in `video_events`, and publication changes. A rejection needs a reason, kept on the video. Before deciding, the server checks that the hold revision and package on your screen are still current, in the same transaction; if not, nothing changes and you are asked to refresh. Autonomy writes `brands.autonomy_mode` and the kill switch writes the `publishing_paused` flag, the same values `pnpm studio autonomy` and `pnpm studio kill-switch` set.

## Connecting real accounts

In dry run, Accounts offers **Connect fake** and, under **To connect a real account**, lists what is still missing. Real connections need, in `.env`, then a restart:

| Setting                                                | Value                                                                                          |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `PUBLISH_MODE`                                         | `live`                                                                                         |
| `VAULT_KEY`                                            | `openssl rand -base64 32`                                                                      |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Google Cloud OAuth client (web application) with YouTube Data API v3 enabled                   |
| `GOOGLE_OAUTH_REDIRECT_URI`                            | `http://127.0.0.1:<port>/oauth/callback`, registered on that client exactly                    |
| `META_APP_ID`, `META_APP_SECRET`                       | Meta app with Instagram Business Login, professional Instagram account                         |
| `META_REDIRECT_URI`                                    | `http(s)://<host>/oauth/callback`, registered in the Meta app exactly (Meta may require https) |

These are the names the worker's publisher binding (`packages/workflows/src/publishing/publisher.ts`) and `.env.example` use, so one `.env` serves both. `.env.example` does not list the two redirect URIs yet; add them yourself. If any setting is missing, the Connect cell names exactly which ones instead of showing a button.

**Connect via Google / Instagram** posts to `/oauth/start`, which checks the request came from this console, sets an HttpOnly session cookie and sends you to the provider with a random `state`. The state is bound to that browser session, the provider and the brand's account, works once and expires after ten minutes; it lives in the server's memory, so a restart means pressing Connect again. The provider returns to `GET /oauth/callback` as a top-level navigation. This can omit Origin and the Strict operator cookie. The proxy checks Host and serves only a fixed form that posts back to the same URL automatically, with a Continue button if scripts are disabled. This POST carries the same-origin Origin, Strict operator cookie and separate OAuth browser cookie. Only then does the server consume the one-use state, hand the code to the publisher and redirect to Accounts. Tokens never reach a page, a log or an action result; only the publisher decrypts them.

Each brand has one YouTube channel and one Instagram account; any number of brands. A channel already attached to another brand is refused ("already attached to Tech in 24"), and a brand cannot swap to a different channel by reconnecting.

## Checks

```sh
pnpm check                                # includes apps/dashboard/test/*.test.ts
pnpm --filter @studio/dashboard build
pnpm --filter @studio/dashboard smoke     # starts the build on a temporary port with its own database
```

`test/dashboard.test.ts` covers decisions through the shared helpers, stale-tab refusal, the board, research, channels and dry-run separation. `test/oauth.test.ts` runs the OAuth round trip against a stubbed provider: missing settings, forged origin, connect, reused, wrong, foreign-session and expired state, cancelled consent, a channel owned by another brand, and no token in any response, page data or console output.

## The eight UI qualities

| Quality                     | Where in the code                                                                                                                                                                                | How to see it                                                                                                                                                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Optimistic updates          | `src/board.tsx`, `useOptimistic` in `Board`                                                                                                                                                      | Press **Approve topic** on Today: the card leaves Needs you at once and shows "Saving…", then the server snapshot replaces it. A refused decision puts the card back and says why.                                                                                             |
| Persistence and restoration | Brand, note, search and view live in the URL (`page.tsx`, `brain.tsx`); decisions and settings live in the database (`actions.ts`)                                                               | Choose a brand, open a note, reload or use Back: the same view returns. Autonomy and the kill switch survive a restart.                                                                                                                                                        |
| Focus management            | `board.tsx` (status message takes focus after a decision), `graph.tsx` (arrow keys), `brain.tsx` (`#note` is focusable)                                                                          | Approve with the keyboard: focus moves to the status line, which a screen reader announces. In the Brain graph, Tab in and use arrow keys; Enter opens the note and focus lands on it.                                                                                         |
| Graceful degradation        | `brain.tsx` plain list, `library.tsx` preview fallback, `oauth.ts` readiness, `learning.tsx` empty states                                                                                        | Without OAuth settings the Connect cell lists what is missing. A missing preview says so. On a fresh database every lane and panel says what will appear there and how. Settings, pause and connect are plain forms; only the board's decision buttons need client JavaScript. |
| Progressive disclosure      | `<details>` in `board.tsx` (Reject…, Other actions, earlier attempts, preview), `library.tsx` (beats), `learning.tsx` (report, measurement table), `channels.tsx` (autonomy, real-account needs) | The reason to act is on the card; the rest opens on demand.                                                                                                                                                                                                                    |
| Tabular figures             | `studio.css` (`font-variant-numeric: tabular-nums` on body, right-aligned `.num` cells)                                                                                                          | Quota bars, source counts and the 24 h / 72 h / 7 d table line up digit for digit.                                                                                                                                                                                             |
| Adjustable autonomy         | `channels.tsx` autonomy form, header kill switch in `page.tsx`, Pause per account                                                                                                                | Controller: set approve all, approve flagged or automatic per brand. Accounts: pause one channel. Header: pause all publishing.                                                                                                                                                |
| Trust calibration           | Mode badge and snapshot time in `page.tsx`; heartbeat, last check and confirmations in `channels.tsx`; `learning.tsx` labels; server-side revision and package check in `actions.ts`             | DRY RUN is on every screen. In dry run the learning panel says its figures are simulated, and live results never include dry-run posts. Health shows the age of every check. A stale tab cannot approve a later package.                                                       |
