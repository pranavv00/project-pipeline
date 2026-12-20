Read `docs/briefs/common-rules.md` before anything else and follow it.

Goal: the dashboard is correct against the merged system and an operator can use it for a whole day, including connecting accounts. The six screens were built in a worktree before publishing, the operator commands and learning were merged, so parts of it duplicate or miss what now exists on `main`.

## Yours

`apps/dashboard/` and `packages/db/src/dashboard.ts` with its tests.

Not yours: `packages/workflows`, `packages/agents`, `packages/publisher`, `apps/cli`. Import from them; if one lacks something you need, say so in your final message instead of changing it.

## Build

1. **One implementation of operator decisions.** `apps/dashboard/src/actions.ts` has its own approve, reject, release, autonomy and kill-switch logic. `packages/workflows/src/publishing/operator.ts` is now the validated implementation the CLI uses. Make the dashboard call it, keep the stale-screen protection the dashboard already has (displayed event revision and package id checked on the server), and delete what becomes duplicate. A decision made in the CLI and one made in the dashboard must be the same rows.
2. **Learning on screen.** Show what M6 now stores: measurements at 24 hours, 72 hours and 7 days per publication, accepted lessons with their evidence count, the weekly report, open experiments, and posting-time advice with its sample size. Dry-run results must never be shown as live performance.
3. **Connecting accounts.** `docs/audits/audit-e2e.report.md` section 4 lists what was missing: an Accounts screen with a Connect button per brand and platform, OAuth start and callback routes, and a one-use `state` bound to the operator session, provider and account that expires in ten minutes. Check what the dashboard already has against that list, finish it using the publisher's `consent` and `connect` functions, and test the whole round trip against a stubbed provider: start, callback with the right state, callback with a wrong, reused or expired state (refused), and the token never appearing in a page, a log or a server action result. With no OAuth client configured, the button explains exactly which environment variables are missing instead of failing. One YouTube channel and one Instagram account per brand, any number of brands; a channel already attached to another brand is refused with a clear message.
4. **Run it and look at it.** Seed with `pnpm studio research --brand demo`, start the dashboard, and visit all six screens. Fix what is broken or reads badly. Check keyboard use, a narrow window, and empty states on a fresh database.
5. Write `apps/dashboard/README.md` so a new operator can start it, and include the eight UI qualities (optimistic updates, persistence and restoration, focus management, graceful degradation, progressive disclosure, tabular figures, adjustable autonomy, trust calibration) each with where it is in the code and how to see it.

## Tests

`pnpm check` including the dashboard tests, `pnpm --filter @studio/dashboard build`, and `pnpm --filter @studio/dashboard smoke`. Add tests for the OAuth round trip, for a decision made through the shared operator helpers, and for dry-run results being kept out of live performance.
