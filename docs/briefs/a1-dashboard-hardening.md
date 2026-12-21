Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Other workers are running. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: Studio's dashboard was redesigned today and is on `main`. It can pause publishing, approve videos, change a brand's autonomy and connect accounts, and nothing stops a web page the operator happens to visit from doing those things for them. Close that before publishing is ever switched to live, and fix four rough edges the redesign left.

## Read as well

`docs/audits/thermo-bugs-security.md`, finding 4, for the hole and the reviewer's evidence. `docs/reports/u1-console-design.md`, the top section, for what the redesign built and what it left undone. `apps/dashboard/AGENTS.md` if present: this Next.js version differs from older ones, so read its own docs under `node_modules/next/dist/docs/` before writing a route, a proxy or a server action.

## Yours

`apps/dashboard/` (all of it) and `packages/db/src/dashboard.ts` with its tests. One other worker will make a one-line change in `apps/dashboard/src/oauth.ts` (calling a helper the publisher will export for reading OAuth settings); leave the settings-parsing part of that file as it is.

## Fix

1. **Only the operator can act (finding 4).**
   - Refuse every request whose `Host` header is not one the dashboard is meant to be reached at (by default `127.0.0.1` and `localhost` on its own port; more through one setting). This is what stops DNS rebinding, and it must run before any page, route or action.
   - A request with no `Origin`, an `Origin` of `null`, or one that does not match the host is refused cleanly for anything that changes state. Today `origin: null` throws and returns a server error.
   - When `PUBLISH_MODE=live`, the dashboard requires an operator session and refuses to start without a passphrase configured (`DASHBOARD_PASSPHRASE` in `.env`). Sign-in compares in constant time, sets a cookie that is `HttpOnly` and `SameSite=Strict`, expires, and can be signed out. Failed sign-ins are slowed down. In `dry_run` on a loopback address no passphrase is needed, so the offline demo stays one command; if a passphrase is set it is required in every mode.
   - The OAuth start and callback routes keep working under these rules; say how the callback (which arrives from Google or Meta as a top-level navigation) passes them.
   - Add `DASHBOARD_PASSPHRASE` and the host setting to `.env.example`; a test there fails if the file and the code drift.
2. **Sample frames on the Styles screen are nearly empty.** Each style's hero shows a still that is a dark frame with only a caption. Show a frame where the scene's content is on screen.
3. **Cover frames are full-size.** The board loads covers of about 1 MB each. Serve covers at the size they are shown, cached, without adding a dependency if FFmpeg (already required) can do it. Report the weight of the Today screen's images before and after.
4. **A deleted route breaks typecheck in a used checkout.** The dashboard's `tsconfig.json` includes `.next/dev/types`, so type stubs left by an old dev server for a page that no longer exists fail `pnpm check` until `.next` is deleted by hand. Make the dashboard's typecheck not depend on stale generated files.
5. **One way to make a world.** `pnpm studio demo-world` is now on `main` and builds six simulated brands whose covers match their videos. The dashboard has its own `test/seed-world.ts` that reuses a few frames across videos. Use the demo world for the dashboard's screenshots and development, and delete what the dashboard's own seed no longer needs. Keep whatever its tests still depend on.

## Tests

One per fix, on behaviour: a request with a foreign `Host` refused on a page, an action and a route; a state-changing request with a missing, `null` or foreign `Origin` refused without a server error; in live mode no page or action without a session, and no start without a passphrase; a wrong passphrase refused and slowed; sign-out ending the session; the OAuth callback still accepted. The size budget (`pnpm --filter @studio/dashboard budget`) still passes.

## Finishing

Take fresh screenshots of the Styles screen and Today with the demo world into `apps/dashboard/docs/screens/`, replacing the old ones, and look at them. Leave a production build running on port 3210 only if nothing is listening there; if something is, do not stop it, and say so.
