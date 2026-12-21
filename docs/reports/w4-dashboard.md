**M5 is implemented and verified.** All six screens use Studio’s database and existing services. Changes are uncommitted for the lead.

**`pnpm check` passed offline — 707 tests across 44 files.** The production build and all eight smoke checks passed.

## Files delivered

| File | What it does |
|---|---|
| `packages/db/src/dashboard.ts` | Board, research, channel health, performance, alerts and note-usage queries. Includes autonomy and fake-account recovery helpers. |
| `packages/db/src/index.ts` | Appends the dashboard exports. |
| `apps/dashboard/package.json` | Next.js 16.5.3, React, Remotion Player and application scripts. |
| `next.config.mjs` | Workspace integration, embedded database loading and shared Remotion context. |
| `tsconfig.json`, `next-env.d.ts` | TypeScript and Next.js configuration. |
| `src/runtime.ts` | Database lifecycle, server configuration, publisher and object storage. |
| `src/actions.ts` | Validated decisions, OAuth, fake connections, account pause, autonomy and kill switch. |
| `src/app/[[...screen]]/page.tsx` | Six routes, navigation, brand selection, mode badge and global controls. |
| `src/app/layout.tsx`, `error.tsx` | Document layout and recoverable error screen. |
| `src/app/studio.css` | Responsive, dense interface with tabular figures and visible keyboard focus. |
| `src/app/media/[id]/route.ts` | Serves stored thumbnails and renders by validated artifact ID. |
| `src/board.tsx` | Five lanes, optimistic decisions, rollback, progress, publication outcomes and review queue. |
| `src/channels.tsx` | Slot strip, channel health, quota bars and account controls. |
| `src/brain.tsx`, `graph.tsx` | Searchable graph, keyboard navigation, list alternative, markdown and agent decisions. |
| `src/library.tsx`, `preview.tsx` | Autopilot feed, style specifications, playable previews and live performance. |
| `src/format.ts` | Timezone-aware timestamps and age formatting. |
| `test/dashboard.test.ts` | Nine seeded database and server-action tests. |
| `test/smoke.ts` | Starts an isolated production server and verifies real rendered data and media. |
| `README.md` | Setup, demo tour, verification and proposed progress-log entry. |

## Contracts and schema

- **No migration required.** No existing schema, state machine or publisher contract changed.
- Added dashboard read exports and `setBrandAutonomy` / `resumeDemoAccount` to the DB package.
- Approval requests carry the displayed event revision and package ID. The server checks both before calling `applyVideoEvent`.
- Available release actions come from `releaseTargets`.
- OAuth uses the publisher’s consent and connection functions. The dashboard maintains a ten-minute, single-use consent session.
- The shared lockfile was restored to respect worktree ownership. The lead needs to regenerate it when integrating the new dashboard dependencies.

## Run it

From the repository root, with dependencies installed:

```bash
pnpm studio research --brand demo
pnpm --filter @studio/dashboard dev
```

Open **http://127.0.0.1:3000**. The research command prints fixture source totals, editorial decisions and briefs.

When using embedded Postgres, run research before starting the dashboard because the database directory supports one process at a time.

| Screen | Demo expectations |
|---|---|
| Today | Tech in 24, five lanes, 18:30 YouTube and 21:00 Instagram slots, editorial holds after research. |
| Autopilot | Six research sources, poll totals, success ages, candidate verdicts and reasons. |
| Brain | Controller and demo notes, searchable graph and markdown reader. |
| Styles | News in 24 hours and Explainer with charts, playable examples and specifications. |
| Controller | Channel health, worker heartbeat, autonomy selector and pending approvals. |
| Accounts | Fake connection, quota indicators, independent pause and resume controls. |

## Verification

```bash
pnpm check
pnpm --filter @studio/dashboard build
pnpm --filter @studio/dashboard smoke
```

| Check | Result |
|---|---|
| Root lint and typecheck | Passed |
| Root offline tests | 707 passed, 44 files |
| Dashboard-specific tests | 9 passed |
| Next.js production build | Passed |
| Seeded HTTP smoke checks | 8 passed |
| Additional HTTP form checks | Fake connect, pause, resume and both kill-switch directions passed |

The smoke fixture verifies a held review, six scores, production progress, 87 RSS reads, 31 new items, 56 refreshed items, both styles, brain markdown and stored thumbnail bytes.

I also fixed a Remotion context mismatch discovered during production smoke testing and corrected Brain’s lookup of recorded note IDs.

## Proposed PROGRESS.md entry

- **Optimistic updates:** decisions move cards immediately and restore them with an explanation on refusal.
- **Persistence and restoration:** URL-backed selections survive reloads and history navigation. Decisions and settings persist in the database.
- **Focus management:** keyboard graph navigation, focusable note reader and decision status messages.
- **Graceful degradation:** plain note list, explicit missing-data states and preview fallbacks.
- **Progressive disclosure:** reasons remain visible while previous attempts, additional actions, previews and specifications expand on demand.
- **Tabular figures:** aligned digits, labelled quota bars and local timestamps.
- **Adjustable autonomy:** per-brand policy, independent channel pauses and global publishing control.
- **Trust calibration:** server-derived mode, snapshot freshness, heartbeat, separate platform outcomes, live-only performance and validated approval evidence.

The copy-ready entry is also in `apps/dashboard/README.md`.

## Remaining verification

Live OAuth and real provider connections were not exercised. No live publishing occurred. Browser interaction and real Postgres were not independently tested.

The final offline root check passed using installed dependencies. pnpm warned that its automatic pre-install lacked cached Next.js metadata after restoring the shared lockfile.

Next.js implementation references are documented in code, including the official [installation](https://nextjs.org/docs/app/getting-started/installation), [server actions](https://nextjs.org/docs/app/getting-started/updating-data) and [Remotion Player](https://www.remotion.dev/docs/player/player) documentation.

**No commit created. No changes left outside the assigned dashboard and DB files.**