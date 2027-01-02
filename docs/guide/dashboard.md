# Dashboard

## Start and sign in

Start from the repository root. The scripts bind to 127.0.0.1. Stop one server before starting another on that port.

Without `DASHBOARD_PASSPHRASE`, the server prints a sign-in link when it starts. Open that link to sign in. Any program or other user on this computer can reach 127.0.0.1, so every page and route needs a session, even in the local demo.

```text
  Sign in to Studio: http://127.0.0.1:3100/session?key=…
```

Each link works once. After you use it, the server prints a new link for the next browser, or for when the eight-hour session ends. A link stops working when the server restarts. If you open a page without a session, it tells you to find the link in the terminal.

```bash
pnpm --filter @studio/dashboard dev -p 3100
```

Server output before shutdown.

```text
▲ Next.js 16.5.3 (webpack)
- Local:         http://127.0.0.1:3100
- Network:       http://127.0.0.1:3100
✓ Ready in 1090ms
Watchpack Error (watcher): Error: EMFILE: too many open files, watch
```

These development server outputs are from 21 December 2026. The default watcher reported too many open files. With polling enabled on port 3110, Today returned HTTP 200. The production server also returned 200.

```bash
WATCHPACK_POLLING=true pnpm --filter @studio/dashboard dev -p 3110
```

Server output before shutdown.

```text
▲ Next.js 16.5.3 (webpack)
- Local:         http://127.0.0.1:3110
- Network:       http://127.0.0.1:3110
✓ Ready in 638ms
✓ Running next.config.mjs took 126ms
○ Compiling /(console)/today/page ...
```

```bash
pnpm --filter @studio/dashboard build
```

Exit 0.

```text
✓ Compiled successfully in 6.0s
┌ ƒ /
├ ƒ /_not-found
├ ƒ /accounts
├ ƒ /api/clip
├ ƒ /api/clip/[id]
├ ƒ /api/clip/[id]/words
├ ƒ /api/clip/setup
├ ƒ /api/live
├ ƒ /api/palette
├ ƒ /api/podcast
├ ƒ /api/podcast/[id]
├ ƒ /autopilot
├ ƒ /brain
├ ƒ /clip
├ ƒ /controller
├ ƒ /design
├ ○ /icon.svg
├ ƒ /media/[id]
├ ƒ /oauth/callback
├ ƒ /oauth/start
├ ƒ /podcast
├ ƒ /results
├ ƒ /styles
└ ƒ /today
```

```bash
pnpm --filter @studio/dashboard start -p 3110
```

Server output before shutdown.

```text
▲ Next.js 16.5.3
- Local:         http://127.0.0.1:3110
- Network:       http://127.0.0.1:3110
✓ Ready in 233ms
✓ Running next.config.mjs took 107ms
```

Next.js now also warns that `next start` does not work with the standalone output the desktop app needs. The smoke check below passed all its routes with `next start` on 29 December 2026.

The server checks its actual listening sockets on startup. Only a verified loopback listener in `dry_run` with no `DATABASE_URL` can omit `DASHBOARD_PASSPHRASE` and use the printed link. A shared Postgres requires it even locally. Setting it also protects the embedded demo. Use at least 12 characters in the root environment file and restart.

```bash
DATABASE_URL=postgres://localhost/studio pnpm --filter @studio/dashboard start -p 3110
```

Exit 1.

```text
Error: Set DASHBOARD_PASSPHRASE because DATABASE_URL is set.
```

I also started a separate server with a temporary passphrase. An unauthenticated request returned 401. A sign-in POST from a different origin returned 403. Same-origin sign-in redirected to Today, which returned 200. After logout the same cookie got 401.

```bash
pnpm --filter @studio/dashboard start -p 3111
```

Exit 0.

```text
▲ Next.js 16.5.3
- Local:         http://127.0.0.1:3111
- Network:       http://127.0.0.1:3111
✓ Ready in 1261ms
```

With `DASHBOARD_PASSPHRASE` set, the server prints no link. Enter the passphrase on the sign-in form instead. The operator cookie is HttpOnly and SameSite Strict. Sign out in the sidebar. Sessions expire after eight hours or a server restart. Failed attempts are delayed and excess requests can return 429. The default hosts are localhost and 127.0.0.1 on the listener port. Signed-in access through another name needs `DASHBOARD_ALLOWED_HOSTS` with comma-separated hosts including non-default ports. Preserve Host and protocol through the proxy. Writes require matching Origin.

## Find the next decision

Check the mode and publishing switch first. **Today** puts the oldest waiting decision first. Open the item to read why it was chosen, play the video, compare reviews, inspect posts, read the script and scenes and follow the event history. Use only the actions offered for the current revision. If a decision is refused after another operator changes the item, refresh and read the new version.

Use the arrows to change decision, Enter for details and Esc to close. A approves, C asks for a change in your own words, X asks for a rejection reason and V repeats review where offered. Z undoes while the notification offers it. R refreshes. Press ? for shortcuts or Command-K for search, navigation, brand filtering and actions. **Rest of today** shows production, bookings and posts. A quiet queue can still have scheduled work.

A decision starts work only while the worker runs. When the worker has been silent for 30 minutes, Today says so and shows how to start it. If your sign-in ends, a decision waits on the page until you sign in again in another tab.

You can move a booked post to an earlier or later slot from its details. You cannot take it off the schedule there. A filmed clip held over its words shows the commands that correct them. The correction itself runs in a terminal.

| Press G then | Screen | What to check |
| --- | --- | --- |
| T | Today (`/today` or `/`) | Waiting items, progress and bookings from videos, events, progress and publications |
| A | Autopilot (`/autopilot`) | Today’s ideas with verdicts and reasons, then what each source read and which did not answer |
| R | Results (`/results`) | Every post with its views and its multiple of the channel’s usual, the best first |
| Y | Your clip (`/clip`) | Turn a clip you filmed into a reel. See [footage](footage.md) |
| H | Shorts (`/shorts`) | Turn one long recording into several shorts. See [shorts](shorts.md) |
| P | Podcast (`/podcast`) | Cut one wide recording of two people. See [podcasts](podcasts.md) |
| B | Brain (`/brain`) | Lessons and the evidence behind them, then search or open linked notes |
| S | Styles (`/styles`) | A sample of every format with how it is built, then the ten looks for your own footage. Samples use illustrative content. |
| C | Controller (`/controller`) | Whether publishing runs, channels that stopped, each brand’s next posts and its autonomy. Open Today to decide a video. |
| O | Accounts (`/accounts`) | Connection state and what each platform still allows today. Connect, pause or reconnect an account here. |

The command palette also opens `/design` for interface components. Results reads the same posts as `pnpm studio results`. See [operating](operating.md) for the weekly report. The brand filter travels in the URL. A simulated account indicates a dry run. The heartbeat records a dispatch tick, not a successful post.

## Connections

A missing setting appears in place of the connection action. Start from Accounts and return to the same browser. The callback uses one-time state bound to the account and session for ten minutes. Continue on the callback form if scripts are disabled. Sign in again if asked. Start over after a restart or expired state. See [going live](going-live.md) for consent changes.

## Route checks

The smoke script starts the production build with temporary data and checks responses. The OAuth cases use invalid state and cross-site requests. This did not exercise real consent. It does not open Results.

```bash
pnpm --filter @studio/dashboard smoke
```

Exit 0.

```text
▲ Next.js 16.5.3
- Local:         http://127.0.0.1:57401
- Network:       http://127.0.0.1:57401
✓ Ready in 55ms
✓ Running next.config.mjs took 14ms
⚠ "next start" does not work with "output: standalone" configuration. Use "node .next/standalone/server.js" instead.
PASS / Check the benchmark source · Approve video
PASS /today 1 being made · Review the compiler release · Rest of today
PASS /autopilot No ideas today · From 87 items read in 1 source · Reading recorded samples
PASS /brain?note=demo%2Fniche demo/niche.md · Every brand · What we learned · simulated platforms
PASS /clip Turn a clip into a reel
PASS /podcast Show whoever is talking · Choose a recording
PASS /styles News in 24 hours · Explainer with charts · Looks for your own footage
PASS /controller How much runs without you · 0 of 1 posted today · Not connected · Ask when unsure
PASS /accounts 1 of 2 channels connected · YouTube uploads · PUBLISH_MODE=live
PASS /accounts?result=expired already used, is older than ten minutes
PASS /media/[id] · seeded thumbnail and non-media ID refused
PASS /oauth/callback and /oauth/start · forged state and cross-site start refused
```
