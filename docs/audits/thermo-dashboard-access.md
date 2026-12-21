# Dashboard access control review: wt/a1-dashboard-hardening at a0afd67

Read-only review of `git diff main...HEAD`. Probed by running the worktree's existing production build (`next start`, built after the last source change) on port 3400 with `DATABASE_URL=`, `PUBLISH_MODE=dry_run` and a scratch PGlite directory, then stopped. Ports 3210 and 3000 were not touched (they belong to the u1-console-design and z1-demo-end-to-end worktrees).

## Findings, most serious first

### 1. Medium: the passphrase-free dry-run exemption trusts the Host header, not the connection's address (confirmed with requests)
`apps/dashboard/src/access.ts:28,34`. `local` is `host === "localhost:PORT" || host === "127.0.0.1:PORT"`, and the Host header is set by the client. The brief allows no passphrase only "in dry_run on a loopback address". If the server listens on anything other than loopback (`-H 0.0.0.0`, a LAN IP, a container), any client gets full access by sending `Host: localhost:<port>`.

Evidence: server bound to the LAN address 192.168.1.123:3400, dry_run, no passphrase:
- `GET http://192.168.1.123:3400/api/live` returned 403. That is correct.
- The same request with `Host: localhost:3400` returned 200.
- `POST /today` with `Host: localhost:3400`, `Origin: http://localhost:3400` and the `switchPublishing` action returned 200, and publishing was paused.

The package scripts bind to 127.0.0.1, so the default setup is not exposed. Instead: the exemption must depend on the address the server listens on, not on the Host header. Refuse to start in dry_run without a passphrase unless the listen address is loopback, or drop the exemption whenever the dashboard is started any other way. Proxy cannot see the peer address, so do this check at startup.

### 2. Medium: one global sign-in throttle lets any client that can reach the port lock the operator out (confirmed with requests)
`apps/dashboard/src/access.ts:48-52`. `retryAt` is shared by every client and is checked before the passphrase. Every attempt, the correct one included, gets 429 while any failed attempt is less than 1 s old.

Evidence: a loop sent `POST /session` with `Origin` set to the server and a wrong passphrase about 4 times a second. Over 10 s, the operator's correct passphrase got: `303 429 429 429 429 429 429 429 429 429`. Sending a matching `Origin` header takes no browser, so a browser page cannot do this, but any local process can. Any host on the network can too, once `DASHBOARD_ALLOWED_HOSTS` or a non-loopback bind exposes the port.

Instead: compare first and return the correct passphrase at once. Slow only the failures by putting them in one shared queue, one per second, with a small cap on how many can wait (so guessing stays at about 1/s). A correct passphrase should never get 429. There is also no minimum passphrase length (Low).

### 3. Low-Medium: "dry run" is decided per process, but whether publishing is live is decided by the worker (read only)
`apps/dashboard/src/access.ts:34` reads the dashboard's own `PUBLISH_MODE`. The publisher runs in the separate `worker` process, which has its own `PUBLISH_MODE` (`package.json:22`, `packages/workflows/src/publishing/publisher.ts:44`). Approvals (`decide`), the pause switch and autonomy are not tied to a mode.

Suppose a worker runs `live` against a shared `DATABASE_URL` Postgres and the dashboard runs with `PUBLISH_MODE` unset or overridden. The dashboard then needs no session, and whatever it approves the live worker publishes. Both read the root `.env` by default, so this takes an explicit override, but nothing at runtime stops it.

Instead: also require a passphrase whenever `DATABASE_URL` is set. Embedded PGlite has a single owner and cannot be shared with a worker. Alternatively, refuse the exemption when the publisher heartbeat in the database says `live`.

### 4. Low: covers return 503 whenever FFmpeg fails, and FFmpeg runs without a concurrency limit (read only)
`apps/dashboard/src/app/media/[id]/route.ts:18-31`, `apps/dashboard/src/covers.ts`. Before this branch a thumbnail was served as stored. Now a missing `ffmpeg` on the server's PATH, or a frame it cannot decode, makes every cover 503. A fallback to the original bytes would keep the board usable.

Width comes only from a fixed map (default 540), and the arguments are constant, with input on stdin. The cache holds at most 128 entries and has a 10 s timeout. So there is no injection, path escape or unbounded cache. The id goes through `ArtifactId`, and the query is limited to `kind IN ('render','thumbnail')`. Distinct ids each start a new FFmpeg with no limit on how many run at once, but only for an authorised caller.

### 5. Low: an OAuth return after the session expired loses the flow (read only)
`apps/dashboard/src/proxy.ts:38`. Sessions live in memory, so a restart or the 8 h expiry while the operator is at the provider ends the session. The auto-submitted POST then gets a bare `Sign in required` (401) page. The state is not consumed, but the operator has to sign in and press Connect again. A redirect to `/session` with a message would be kinder.

## What held (tried, nothing got through)

**1. Host allowlist.** Refused with 403: foreign Host on `/today`, `/api/live`, `/api/palette`, `/media/x`, `/_next/static/...`, `/favicon.ico`, `/icon.svg`, `/session` and `/oauth/callback`. Also refused: `localhost.:3400` (trailing dot), `localhost` and `127.0.0.1` without a port, `[::1]:3400`, `127.0.0.1:3400.evil.com`, `127.0.0.1:34000`, `localhost:3400,evil`, and HTTP/1.0 with no Host. Mixed case is lowercased and accepted, which is correct. `X-Forwarded-Host: evil` is ignored, because the check reads `Host`. An absolute-URL request line gets Next's own 308 before the proxy runs, and no handler is reached. Matching is exact, with no prefix or substring matching. `proxy.ts` has no matcher, so it runs before every route, static file included. Next sets `PORT` from `-p`, so other ports work.

**2. Origin.** Against `switchPublishing`, these were all 403: no Origin, `Origin: null`, a foreign origin, the same host on port 3210, https for an http server, and the origin with a trailing slash. Only an exact match got 200. Every non-GET/HEAD request is checked in proxy. All six server actions (`decide`, which also covers approve and reject, `reschedule`, which also covers undo, `switchPublishing`, `autonomy`, `pause` and `connectFake`) check again through `runtime("action")`. `/oauth/start` checks again with `sameOrigin`. No GET path changes state: only `actions.ts` and `oauth.ts` write. `X-Forwarded-Proto` is applied the same way in proxy (`nextUrl.protocol`) and in actions.

**3. Session.** `next start` with `PUBLISH_MODE=live` and `DASHBOARD_PASSPHRASE="  "` refuses to start. With a passphrase set, signed out:
- page requests (`Accept: text/html`) to `/today`, `/`, `/accounts`, `/api/live`, `/api/palette`, `/media/x` and `/_next/static` are redirected (303) to `/session`;
- the same requests without that header get 401, as do POST `/oauth/start` and POST `/oauth/callback`.

The token is 32 random bytes kept in an in-memory Map, so it cannot be forged and does not survive a restart. The passphrase is compared as SHA-256 digests with `timingSafeEqual`. The cookie is `HttpOnly; SameSite=Strict; Max-Age=28800`, plus `Secure` behind https. A failed sign-in took about 1.0 s. After sign-out the old token got 401. An authenticated server action succeeded, so proxy and actions see the same session Map in the production server. A sign-in without Origin got 403, so login CSRF is blocked.

**4. Dry-run exemption.** No header, query or per-request way to switch to dry run: mode comes only from process env, and `PUBLISH_MODE` values other than exactly `live` or empty fail at startup in `loadConfig`. The gaps are findings 1 and 3.

**5. OAuth return.** The intermediate page carries no provider input and posts to its own URL: `<form method="post">` with no action, so it cannot be made to post elsewhere. It sends `Referrer-Policy: same-origin` and `X-Frame-Options: DENY`. The POST needs the operator session and an exact Origin. The one-use state is still tied to the browser by the separate Lax `SESSION_COOKIE` set at `/oauth/start`, and `finishConnection` is unchanged. An attacker who sends the operator to `/oauth/callback?code=THEIRS&state=X` has no valid state bound to the operator's browser, so they cannot attach their own account.

**6. Media.** See finding 4. There is no path escape: the key comes from the database, not the request.

**7. Secrets.** No passphrase or token appeared in the server log or in the authenticated HTML (grepped for the passphrase). `.next/static` has no `DASHBOARD_PASSPHRASE`, `studio-operator` or `retryAt`. `Shell` is a server component.

**8. Removed or changed.** `referrer` went from `no-referrer` to `same-origin`. This is needed so form POSTs send a real Origin, and it leaks nothing across origins. `handleStart`'s parsed origin comparison is now an exact string match, which is stricter. The thumbnail PNG/JPEG sniffing is gone because the output is now always JPEG. `test/seed-world.ts` is deleted, which is test-only. The offline demo still works: dry_run with no passphrase on 127.0.0.1 or localhost gave 200, and the action worked.

`test/access.test.ts` and `test/oauth.test.ts` pass (20 tests).

## Verdict
The fix closes finding 4 for the case it was written for: a browser page (cross-site requests or DNS rebinding) cannot act for an operator on a loopback-bound dashboard. Safe to merge after two small changes:
- Finding 1: base the exemption on the listen address, not on Host.
- Finding 2: a correct passphrase must never be throttled.

Both only matter once the port can be reached by something other than the operator's browser, which is exactly the setup `DASHBOARD_ALLOWED_HOSTS` exists for. Finding 3 should be fixed before a shared Postgres with a live worker is used. Findings 4 and 5 are optional.

## Not covered
- A real Google or Meta round trip, and testing in a real browser that the Strict cookie rides the auto-submitted POST. I relied on the worker's browser check and the code.
- Live media resizing against seeded thumbnails: the scratch database had none on Today.
- Live mode with a passphrase (only dry_run with a passphrase was run; the code path is the same).
- `next dev`, including whether its proxy and render workers share the session Map.
- Running a TLS reverse proxy for real (only simulated with `X-Forwarded-Proto`).
