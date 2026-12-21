Implemented all five fixes. **`pnpm check` and the dashboard size budget passed.** Changes are uncommitted.

## Findings

All five are consistent with the original code. I verified the fixes through startup checks and functional requests. I did not independently replay the reviewer's bypass attempts.

| Finding | Result | Fix |
|---|---|---|
| 1. Loopback exemption | Confirmed by inspection | Startup checks the actual listening socket. |
| 2. Operator lockout | Confirmed by inspection | Correct passphrases proceed immediately. Five failures can queue, draining one per second. Minimum length is 12 characters. |
| 3. Shared Postgres | Confirmed by inspection | A configured `DATABASE_URL` requires a passphrase. |
| 4. Cover failures | Confirmed by inspection | Serve original bytes on resize failure, warn once, and limit concurrent resizes to two. |
| 5. OAuth session expiry | Confirmed by inspection | Sign in and resume the same connection. Pending grants survive dashboard restarts and remain single-use. |

## Files changed

- `apps/dashboard/next.config.mjs` — startup validation and actionable refusal messages.
- `apps/dashboard/src/access.ts` — session policy, bounded failure queue and OAuth continuation.
- `apps/dashboard/src/proxy.ts` — sign-in form for expired OAuth sessions.
- `apps/dashboard/src/oauth.ts` — persistent, atomically consumed grants using the existing `system_flags` table. No schema migration.
- `apps/dashboard/src/covers.ts` — concurrency limit and fallback.
- `apps/dashboard/src/app/media/[id]/route.ts` — correct PNG/JPEG response type.
- `apps/dashboard/test/access.test.ts` — startup and sign-in regression tests.
- `apps/dashboard/test/covers.test.ts` — fallback and concurrency tests.
- `apps/dashboard/test/oauth.test.ts` — resumed connection and one-use state tests.
- `.env.example` — clarified both dashboard settings. The existing environment-example test passed unchanged.

## Verification

Production requests on temporary port 34761 returned:

| Check | Result |
|---|---|
| Non-loopback startup without passphrase | Exit 1, loopback requirement |
| Shared database without passphrase | Exit 1, `DATABASE_URL` requirement |
| Short passphrase | Exit 1, minimum length requirement |
| Embedded demo `GET /today` | 200 |
| Embedded demo `GET /api/live` | 200 |
| Protected `GET /api/live`, signed out | 401 |
| Valid `POST /session` | 303 → `/today` |
| Protected `GET /api/live`, signed in | 200 |

The development server also returned 200 on `/api/live` with file-watcher polling enabled.

Request-level tests verified immediate successful sign-in during queued failures, 429 above the cap, stored PNG fallback with 200, and successful OAuth continuation followed by rejection of reused state.

**`pnpm check`**, run once:

```text
Test Files  101 passed (101)
Tests       1689 passed | 3 expected fail (1692)
== ci passed
```

**Size budget:** all six screens passed. Today measured 163.2/170 kB gzip. The remaining screens measured 147.6–149.7/158 kB.

## Not checked

- Forged-host bypass requests or the original lockout attack.
- Real Google or Meta consent, browser cookie behavior, or an actual process restart during consent.
- A live publishing worker or external Postgres instance.

Ports 3210 and 3000 were untouched. Both temporary servers were stopped.