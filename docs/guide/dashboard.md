# Dashboard

## Start and sign in

Start from the repository root. The scripts bind to 127.0.0.1. Open `/today` at the Local address printed by the server. Stop one server before starting another on that port.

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

The default watcher reported too many open files here. With polling enabled on port 3110, Today returned HTTP 200. The production server also returned 200.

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
✓ Compiled successfully in 10.1s
┌ ƒ /
├ ƒ /accounts
├ ƒ /api/live
├ ƒ /api/palette
├ ƒ /autopilot
├ ƒ /brain
├ ƒ /controller
├ ƒ /design
├ ƒ /media/[id]
├ ƒ /oauth/callback
├ ƒ /oauth/start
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

The server checks its actual listening sockets on startup. Only a verified loopback listener in `dry_run` with no `DATABASE_URL` can omit `DASHBOARD_PASSPHRASE`. A shared Postgres requires it even locally. Setting it also protects the embedded demo. Use at least 12 characters in the root environment file and restart.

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

Enter the passphrase on the sign-in form. The operator cookie is HttpOnly and SameSite Strict. Sign out in the sidebar. Sessions expire after eight hours or a server restart. Failed attempts are delayed and excess requests can return 429. The default hosts are localhost and 127.0.0.1 on the listener port. Signed-in access through another name needs `DASHBOARD_ALLOWED_HOSTS` with comma-separated hosts including non-default ports. Preserve Host and protocol through the proxy. Writes require matching Origin.

## Find the next decision

Check the mode and publishing switch first. **Today** puts the oldest waiting decision first. Open the item to read why it was chosen, preview the video, compare reviews, inspect posts, read the script and scenes and follow the event history. Use only the actions offered for the current revision. If a decision is refused after another operator changes the item, refresh and read the new version.

Use the arrows to change decision, Enter for details and Esc to close. A approves, X asks for a rejection reason and V repeats review where offered. Z undoes while the notification offers it. R refreshes. Press ? for shortcuts or Command-K for search, navigation, brand filtering and actions. **Rest of today** shows production, bookings and posts. A quiet queue can still have scheduled work.

| Press G then | Screen | What to check |
| --- | --- | --- |
| T | Today (`/today` or `/`) | Waiting items, progress and bookings from videos, events, progress and publications |
| A | Autopilot (`/autopilot`) | Sources today, recorded versus live readings, counts and last success from polls, then ideas with verdicts and reasons |
| B | Brain (`/brain`) | Lessons, experiments, report and checkpoint readings, then search or open linked notes and see their use |
| S | Styles (`/styles`) | Format, beats, components, sample and performance by version. Samples use illustrative content. |
| C | Controller (`/controller`) | Publisher heartbeat, channels, checks, last confirmations, next slots, quota and autonomy. Open Today to decide a video. |
| O | Accounts (`/accounts`) | Connection state, token age and quota by destination. Pause or reconnect one account here. |

The command palette also opens `/design` for interface components. There is no dedicated Results route at this revision. See [operating](operating.md) for the CLI report. The brand filter travels in the URL. A simulated account indicates a dry run. The heartbeat records a dispatch tick, not a successful post.

## Connections

A missing setting appears in place of the connection action. Start from Accounts and return to the same browser. The callback uses one-time state bound to the account and session for ten minutes. Continue on the callback form if scripts are disabled. Sign in again if asked. Start over after a restart or expired state. See [going live](going-live.md) for consent changes.

## Route checks

The smoke script starts the production build with temporary data and checks responses. The OAuth cases use invalid state and cross-site requests. This did not exercise real consent.

```bash
pnpm --filter @studio/dashboard smoke
```

Exit 0.

```text
▲ Next.js 16.5.3
- Local:         http://127.0.0.1:59483
- Network:       http://127.0.0.1:59483
✓ Ready in 170ms
✓ Running next.config.mjs took 47ms
PASS / Check the benchmark source · Approve video
PASS /today 1 being made · Review the compiler release · Rest of today
PASS /autopilot 87 items today · 31 new · Reading recorded samples
PASS /brain?note=demo%2Fniche demo/niche.md · controller · What we learned · simulated platforms
PASS /styles News in 24 hours · Explainer with charts · bar chart
PASS /controller 1 thing waits for you · 18:30 · 21:00 · Connected (simulated) · Approve flagged
PASS /accounts 24 h Connect · Connected (simulated) · 100 uploads · PUBLISH_MODE=live
PASS /accounts?result=expired already used, is older than ten minutes
PASS /media/[id] · seeded thumbnail and non-media ID refused
PASS /oauth/callback and /oauth/start · forged state and cross-site start refused
```
