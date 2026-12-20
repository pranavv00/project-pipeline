# Studio operator dashboard

Run from the repository root with installed workspace dependencies. This is a single-operator, loopback-only console. It has no login. Keep it on the operator’s machine.

```sh
pnpm --filter @studio/dashboard dev
```

Open http://127.0.0.1:3000. Refresh reads a new snapshot. With no DATABASE_URL the dashboard migrates the local embedded database and seeds Tech in 24 if empty. Only one process may open that directory at a time. To see fixture research, stop the dashboard, run `pnpm studio research --brand demo` with the default fixture settings, then restart the dashboard. The CLI prints source totals, editorial decisions and briefs. For concurrent workers use the same Postgres DATABASE_URL as the CLI and run `pnpm db:migrate` to seed it.

The server reads the repository .env. PUBLISH_MODE defaults to dry_run. For live connections the publisher requires VAULT_KEY and the dashboard reads YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and YOUTUBE_REDIRECT_URI or the corresponding INSTAGRAM_ variables. Register the exact callback ending in /accounts. Start consent in Accounts, return in the same browser, then select Finish OAuth connection within ten minutes. The one-time grant lives in one server process and expires on restart. The publisher handles token exchange and storage. Do not expose the local console publicly.

## Demo tour

| Route | Tech in 24 |
| --- | --- |
| / or /today | Five lanes and the 18:30 YouTube and 21:00 Instagram slots in India time. Fresh installs have no videos. After research, look in Needs you for editorial holds. |
| /autopilot | Six sources with today's poll totals, last success and an all-dates candidate ledger. Unchecked sources show that explicitly. |
| /brain | Demo and controller links. Search for niche, open the note and see recorded agent uses. Plain list is keyboard accessible. |
| /styles | News in 24 hours and Explainer with charts, playable sample scenes, components, specifications and measured live results when available. |
| /controller | Channel health, heartbeat, approve all policy and pending holds. A topic approval precedes any review scores. |
| /accounts | Disconnected destinations initially. Connect fake, pause and resume individual channels offline. |

## Verification

```sh
pnpm check
pnpm --filter @studio/dashboard build
pnpm --filter @studio/dashboard smoke
```

The root check includes the seeded action and query tests. The production build lists the screen and media routes. Smoke starts that build on a temporary loopback port with an isolated PGlite database and disk store, prints PASS per route, then stops and removes the fixture. It checks a six-score review, a progress line, RSS counts, a fake channel, markdown, formats and thumbnail bytes. Run `pnpm --filter @studio/dashboard start` to serve the build with normal settings.

## M5 dashboard — proposed PROGRESS.md entry

- **Optimistic updates.** Approvals move and rejections disappear immediately. A refused action restores the card and reports the failure.
- **Persistence and restoration.** URLs preserve brand, note, search and list view across reloads and history. Decisions and operator settings persist in the database.
- **Focus management.** Arrow keys navigate graph links. Note links target a focusable reader. Decisions move focus to a status message.
- **Graceful degradation.** The list works without graph interaction. Missing previews, evidence and checks get explicit fallbacks.
- **Progressive disclosure.** Reasons and current work stay visible. Older attempts, alternate actions, video previews and style details expand on demand.
- **Tabular figures.** Aligned digits, labelled quota bars and local timestamps support comparisons.
- **Adjustable autonomy.** Controller saves a policy per brand. Accounts pauses one channel. The global publishing switch stays in the header.
- **Trust calibration.** Server mode, snapshot time, heartbeat age and per-platform confirmations are visible. Live performance excludes simulations. The server checks the displayed revision and package before asking the state machine to apply a decision.
