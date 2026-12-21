Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Other workers are running. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end. You cannot run `git commit` from your sandbox; leave your changes uncommitted.

Goal: this branch adds the dashboard's access control. An independent reviewer tried to get past it by sending real requests. It holds against a web page the operator visits, which is what it was built for. It does not hold once anything other than the operator's own browser can reach the port. Fix the five findings, and nothing else.

You are in the worktree of the branch (`wt/a1-dashboard-hardening`); the work under review is its last commit. The review, with file, line and the requests that got through, is `/Users/apple/Developer/Next Startup/piepline/docs/audits/thermo-dashboard-access.md`. Read it first, then confirm each finding yourself. If one is wrong, say so with the evidence.

## Yours

`apps/dashboard/` only, `.env.example`, and the test that checks `.env.example` against the code.

## Fix

1. **Who needs no passphrase is decided by where the server listens, not by a header (finding 1).** In dry run with no passphrase, "local" is read from the `Host` header, which the caller sets. Bound to a network address, a request with `Host: localhost:<port>` paused publishing. Decide once, at start-up: a session is not needed only when all three hold: the server listens on a loopback address, publishing is `dry_run`, and the database is the embedded one (no `DATABASE_URL`). In every other case a passphrase is required and the dashboard refuses to start without one, with a message that says which condition failed. The third condition answers finding 3: a dashboard on a shared Postgres can approve what a live worker then publishes, whatever its own `PUBLISH_MODE` says.
2. **A wrong passphrase must not lock the operator out (finding 2).** One global timer is checked before the passphrase is compared, so a loop of wrong attempts kept the right passphrase out for as long as it ran. Compare first and let a correct passphrase straight through. Slow only failures, through one shared queue at about one a second, with a cap on how many may wait; over the cap a failure is refused at once. Refuse to start with a passphrase shorter than 12 characters.
3. **A cover still loads when resizing fails (finding 4).** If FFmpeg is missing or fails, serve the stored file as before and log once. Limit how many resizes run at the same time.
4. **An OAuth return after the session ended is not a dead end (finding 5).** Sessions live in memory, so a restart or the eight-hour expiry while the operator is at Google or Meta leaves a bare "Sign in required". Send them to sign in, and after signing in bring them back to finish the same connection, with the one-use state still checked.
5. **`.env.example`** says in one line each what `DASHBOARD_PASSPHRASE` and the allowed-hosts setting are for and when a passphrase is required.

## Tests

On behaviour, sending requests the way the reviewer did: bound to a non-loopback address in dry run with no passphrase, the dashboard refuses to start; with `DATABASE_URL` set and no passphrase, it refuses to start; on loopback, dry run, embedded database, no passphrase, the offline demo still works; a forged `Host: localhost` on a non-loopback bind gets no exemption; the correct passphrase succeeds at once while wrong attempts are queued; failures over the cap are refused; a short passphrase refuses to start; a cover is served when the resizer fails; an OAuth return with no session leads to sign-in and then completes.

## Finishing

`pnpm check` must pass. The size budget (`pnpm --filter @studio/dashboard budget`) must still pass. Do not stop or start anything on port 3210 or 3000; use another port for your own testing and stop what you start. Your final message: for each finding, confirmed or not; what you changed, file by file; the requests you sent and what came back; the `pnpm check` result; what you did not check.
