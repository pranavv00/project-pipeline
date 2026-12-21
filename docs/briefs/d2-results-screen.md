Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Many workers are running at once and the machine is busy. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: the operator decided Studio works toward views it cannot promise. The numbers exist (`pnpm studio results`): for every confirmed post its views, views per hour, and its multiple against the brand's own median. There is no screen for them. Build the Results screen in the dashboard, in the design system that is already there.

## Read

`packages/db/src/results.ts` and `packages/workflows/src/results/README.md` (the queries and what each number means, including when a number is not shown). `apps/dashboard/src/ui/` (tokens, parts, shell) and `apps/dashboard/src/screens/` (how the six screens are built; `autopilot` and `accounts` are the closest in shape). `docs/reports/u1-console-design.md`, the top section, for the design rules the screens follow. `docs/REEL-ANALYSIS.md`, section 2B, for the reference product's results grid. `apps/dashboard/AGENTS.md` if present: this Next.js version differs from older ones, so read its docs under `node_modules/next/dist/docs/` before writing a route.

## Yours

`apps/dashboard/` only: a new screen under `src/screens/results/`, its route, its entry in the rail and the command palette, its tests, its screenshots under `docs/screens/`. Read `packages/db` and `packages/workflows`; do not change them. If a query the screen needs is missing, say so in your report.

## Build

1. **One thing first**, like the other screens: which posts are doing better than this brand usually does, and which worse. A row per post, newest first: its cover at 9:16, title, platform, age, views, views per hour, and the multiple against the brand's median, shown as a plain figure with its meaning in words on hover. Best and worst are marked, without colour being the only signal.
2. **Honest about what it does not know.** A post too young for a multiple, or a brand with fewer than ten comparable posts, shows that in words, not a zero or a dash with no explanation. Simulated posts are labelled as simulated on every row and never share a list with real ones.
3. **By day and by week**, as two small tables under the list. No chart library; if a sparkline earns its place, draw it in SVG with the tokens.
4. **Brand tabs** that persist in the URL, as on the other screens. The slot rule each post was booked under (configured, chosen from results, or moved by the operator) and the switch that turns "choose slots from results" on or off for the brand, through the same shared operator helper the CLI uses.
5. **Nothing promises anything.** No copy states or implies a number of views the system will reach. A test checks the screen's strings for that.
6. Loading, empty, error and stale states. Works at 390 px wide. Stays inside the size budget (`pnpm --filter @studio/dashboard budget`), with a budget line for the new screen.

## Finishing

Seed a world with `pnpm studio demo-world` in your worktree, build, and take screenshots of the screen at 1440 by 900 and 390 by 844 into `apps/dashboard/docs/screens/`. Look at each one before you call it done. Do not stop or start anything on port 3210 or 3000; use another port and stop what you start.
