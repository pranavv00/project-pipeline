Built **Results** at `/results`, with brand tabs, newest-first posts, median comparisons, Best and Worst labels, daily and weekly totals, and per-brand slot switches.

[Desktop screenshot](apps/dashboard/docs/screens/results.png) · [Phone screenshot](apps/dashboard/docs/screens/results-phone.png)

### Changes

- `src/screens/results/` — screen, responsive styles, and reads for selected covers and slot preferences.
- `src/app/(console)/results/` — route and loading state, using the existing error and freshness handling.
- `src/ui/screens.ts` — rail and command palette entry, with `G R` shortcut.
- `src/actions.ts` — authorized slot changes through the CLI’s `setResultSlots` helper.
- `test/results.test.ts`, `test/budget.ts`, `test/screens.ts` — seven tests, size budget and screenshot captures.

No schema or shared package changes. The existing results query lacks selected cover IDs and slot preferences, so the dashboard reads those separately.

### Verification

| Check | Result |
|---|---|
| Demo seed | 6 brands, 348 simulated posts |
| Production build | Passed |
| Results tests | 7 passed |
| Dashboard typecheck and changed-file lint | Passed |
| JavaScript budget | 147.7 / 158 kB |
| Browser verification | Both sizes inspected, switch toggled and restored |

**Full check caveat:** The single `pnpm check` run stopped on a test import lint error. I fixed it and passed targeted verification. The full suite remains unverified.

The default demo render failed to launch its browser, so I used `pnpm studio demo-world --no-render` with bundled media. Both screenshots show the comparison filter enabled. The temporary server is stopped.

Run locally with `pnpm --filter @studio/dashboard start -p 34672`, then open `/results`.