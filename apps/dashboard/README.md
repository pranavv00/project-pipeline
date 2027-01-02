# Studio operator dashboard

The operator's console for Studio: six screens on the live database, the same decisions as the CLI, and the place to connect each brand's YouTube channel and Instagram account. It listens on 127.0.0.1 and serves a single operator.

## Start it

From the repository root, with dependencies installed:

```sh
pnpm studio demo-world                     # six simulated brands with matching covers and videos
pnpm --filter @studio/dashboard build
pnpm --filter @studio/dashboard start      # open the sign-in link it prints
# or, while editing the code:
pnpm --filter @studio/dashboard dev
```

Use `-p 3100` with start or dev to change the port. For faster development use `pnpm studio demo-world --no-render` to load the bundled media. The screenshot runner uses the same world. With the production build running on port 3000, run

```sh
pnpm --filter @studio/dashboard screens --sign-in <link> --only today,styles,today-phone,styles-phone
pnpm --filter @studio/dashboard budget --sign-in <next link>
```

## Operator access

Only `localhost` and `127.0.0.1` on the server port are accepted by default. Set `DASHBOARD_ALLOWED_HOSTS` in the repository `.env` to additional comma-separated Host values, including non-default ports. Use HTTPS for remote access and preserve Host and the original protocol at the reverse proxy. Every write requires a matching Origin.

Without `DASHBOARD_PASSPHRASE`, the server prints a one-time sign-in link when it starts, as Jupyter does. Open it to sign in. After each use it prints the next link. Every page and route needs a session, because anything on this computer can reach 127.0.0.1. The screenshot, budget and perf tools take that link as `--sign-in <link>`.

Set `DASHBOARD_PASSPHRASE` to a long, unique secret in `.env` and restart to sign in with a form instead. It is mandatory for live mode, Postgres and any additional hosts. The HttpOnly, SameSite=Strict operator cookie expires after eight hours. Sign out in the sidebar to revoke it immediately. Sessions belong to this server process and end on restart. Failed sign-ins are limited to one attempt per second across the console.

**Which database.** With no `DATABASE_URL` the dashboard and the CLI share the embedded database in `.studio/pglite`. The embedded database allows one process at a time, so run CLI commands first and then start the dashboard (or stop the dashboard to run one). On first start the dashboard migrates it and seeds the demo brand, Tech in 24. To run the CLI and the dashboard side by side, use the compose Postgres: `pnpm stack:up`, copy `.env.example` to `.env`, run `pnpm db:migrate`. Both read the repository `.env`.

**Mode.** `PUBLISH_MODE` defaults to `dry_run`: fake platforms, fake accounts, nothing uploaded. Every screen shows DRY RUN or LIVE in the header, next to the kill switch.

## The seven screens

Each screen opens with its answer as the heading and puts the one thing to do first. Detail opens on demand.

| Route               | What it is for                                                                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/today` (also `/`) | The next decision, with its video, then the rest grouped by reason. The day's posting times, work in progress and posts open below.                               |
| `/autopilot`        | Today's ideas, best first, with the editor's verdict. Items it only read say Not picked. A source that did not answer is named; the counts per source open below. |
| `/results`          | How many posts beat their channel's usual, the best ones first, then every post as a wall of covers with views and its multiple.                                  |
| `/shorts`           | Upload one long recording of yourself and get several shorts, best first, each with where it sits and why it was picked.                                          |
| `/podcast`          | Upload one wide recording of two people, watch the edit being made, play it and jump to any cut.                                                                  |
| `/brain`            | The newest lesson per brand and platform, with the evidence behind it on demand, then the notes the agents read.                                                  |
| `/styles`           | A gallery of every format. Press one to play its sample and read how it is built. The looks for your own footage follow.                                          |
| `/controller`       | Whether publishing runs. A channel that stopped comes first, then each brand's next posts and how much runs without you.                                          |
| `/accounts`         | Connect, bring back and pause each brand's YouTube channel and Instagram account, and what the platforms still allow today.                                       |

Pick a brand in the header to narrow every screen to it; the choice stays in the URL.

## Decisions

Approve, reject and release go through `decideVideo` and `operatorActions` in `packages/workflows/src/publishing/operator.ts`, the same functions as `pnpm studio approve | reject | release | inbox`. A dashboard decision writes the same rows: an operator sign-off review against the reviewed package, an `operator` event in `video_events`, and publication changes. A rejection needs a reason, kept on the video. Before deciding, the server checks that the hold revision and package on your screen are still current, in the same transaction; if not, nothing changes and you are asked to refresh. Autonomy writes `brands.autonomy_mode` and the kill switch writes the `publishing_paused` flag, the same values `pnpm studio autonomy` and `pnpm studio kill-switch` set.

A decision starts work only while the worker runs. When its last heartbeat is older than 30 minutes, Today says so, says how to start it, and says that a decision is saved and waiting. If the sign-in ends, a decision stays on the page and is sent once you have signed in again in another tab. A half-written reason is kept in the browser tab until it is sent.

A booked post moves to an earlier or later slot from its details. It cannot be taken off the schedule here, because the worker books a reviewed video again within a minute.

## Connecting real accounts

In dry run, Accounts offers **Connect** for a simulated account and, under **What connecting real accounts will need**, lists what is still missing. Real connections need, in `.env`, then a restart:

| Setting                                                | Value                                                                                          |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `PUBLISH_MODE`                                         | `live`                                                                                         |
| `VAULT_KEY`                                            | `openssl rand -base64 32`                                                                      |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Google Cloud OAuth client (web application) with YouTube Data API v3 enabled                   |
| `GOOGLE_OAUTH_REDIRECT_URI`                            | `http://127.0.0.1:<port>/oauth/callback`, registered on that client exactly                    |
| `META_APP_ID`, `META_APP_SECRET`                       | Meta app with Instagram Business Login, professional Instagram account                         |
| `META_REDIRECT_URI`                                    | `http(s)://<host>/oauth/callback`, registered in the Meta app exactly (Meta may require https) |

These are the names the worker's publisher binding (`packages/workflows/src/publishing/publisher.ts`) and `.env.example` use, so one `.env` serves both. `.env.example` does not list the two redirect URIs yet; add them yourself. If any setting is missing, the channel names exactly which ones instead of showing a button.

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

| Quality                     | Where in the code                                                                                                | How to see it                                                                                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Optimistic updates          | `useOptimistic` in `screens/today/board.tsx`                                                                     | Approve on Today: the card leaves at once, then the server's answer replaces it. A refused decision puts the card back and says why.                           |
| Persistence and restoration | Brand, note, search and list length live in the URL; decisions and settings live in the database                 | Choose a brand, open a note, reload or use Back: the same view returns.                                                                                        |
| Focus management            | `screens/today/board.tsx`, `screens/brain/graph.tsx`, `ui/overlays.tsx`                                          | Approve with the keyboard: focus moves to the next decision. Closing a dialog returns focus to what opened it.                                                 |
| Graceful degradation        | Plain forms for autonomy, pause, connect and slots; `styles.tsx` when a sample is missing                        | Turn JavaScript off: those settings still save.                                                                                                                |
| Progressive disclosure      | `<details>` in Results, Brain, Autopilot and the video panel; the style dialog                                   | The answer is on the page; the evidence opens on demand.                                                                                                       |
| Tabular figures             | `font-variant-numeric` in `ui/base.css` and `.num` cells                                                         | Totals and allowances line up digit for digit.                                                                                                                 |
| Adjustable autonomy         | `Autonomy` in `screens/channels/channels.tsx`, the kill switch in the rail, Pause per account                    | Controller sets how much runs without you, per brand.                                                                                                          |
| Trust calibration           | The mode mark in the rail, `LiveNotice` in `ui/shell-client.tsx`, the revision and package check in `actions.ts` | DRY RUN is on every screen and simulated figures say so. A banner appears only when the page is offline or behind. A stale tab cannot approve a later package. |
