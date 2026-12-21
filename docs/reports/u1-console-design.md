# u1 console design: work report

The complete final message goes at the top of this file when the work is finished. Below it is
the running log, newest last.

## Log

### 2026-12-21: before the owner's direction

- Read the brief (`docs/briefs/u1-console-design.md`), the common rules, `docs/BRIEF.md`,
  `PROGRESS.md`, `docs/REEL-ANALYSIS.md` and all existing dashboard code. Looked at the reference
  frames for the day board, Autopilot, Brain, Styles and Controller.
- Built the old dashboard as a baseline.
- Added dependencies, each pinned exactly: `@dnd-kit/react@0.5.4` (MIT) for drag and drop with
  pointer and keyboard; `@radix-ui/react-dialog@1.3.6`, `@radix-ui/react-dropdown-menu@2.3.1` and
  `@radix-ui/react-tooltip@1.5.1` (MIT) for overlays with correct focus handling; `lucide-react@1.94.0`
  (ISC) for icons. Rejected `@dnd-kit/core` 6.x (no release in two years), sonner (a toast stack is a
  few lines) and, at first, cmdk.
- Started the design system in `apps/dashboard/src/ui/`: tokens, base, parts, shell, fonts,
  React parts, overlays. Contrast test (`test/contrast.test.ts`) checks every text token is at
  least 4.5:1 on every surface.
- `packages/db/src/dashboard.ts`: `readBoard` now also returns `sensitive`, `candidate_url`, `score`,
  the publication `id` and its newest metrics reading. Added `readLiveStamp` (a cheap fingerprint
  for live polling) and `readVideoDetail` (everything the detail panel shows).
- `actions.ts`: added `reschedule` (move a booked post earlier or later through the publisher's own
  `move`, which takes the lock and checks quota; refused if the slot on screen is stale).
- Today's rules in `screens/today/model.ts` (lanes, drop rules, labels), kept free of React so they
  can be tested. Drag only asks for an action the shared operator helpers already allow.
- Wrote `test/seed-world.ts` (six brands covering every lane and hold) and `test/screens.ts`
  (headless Chrome screenshots over the DevTools protocol). Ran a real `run-day` for the demo brand
  so the seed has real renders and frames.

### 2026-12-21: after the owner's direction ("crazy good, not AI-generated, much faster")

- Measured the old production build first (`test/perf.ts`, headless Chrome, median of 5):
  TTFB 8–20 ms, TTI 16–32 ms, screen-to-screen 35–60 ms, and 443–1030 kB of JavaScript per screen.
  The 1030 kB came from the Remotion player being bundled into the single catch-all page that served
  every screen.
- Changed the visual point of view, because the first token set read as a default dark dashboard
  (purple focus ring, gradient logo, Inter everywhere):
  - warm graphite neutrals, a flat muted aubergine rail, and one accent, signal orange, used only
    for "needs you";
  - status shown as a dot and a word, not tinted pills;
  - IBM Plex Sans for words, IBM Plex Mono for figures (Inter dropped), Plex Sans Devanagari for
    Hindi under the same family name; all bundled with their OFL licences;
  - a warm white primary button, quiet reject until confirmed, flat logo mark.
- Restructured routing for speed: one route per screen under `app/(console)/`, with the shell in
  the group layout so the rail, palette, toasts and live connection stay mounted. Each screen has a
  `loading.tsx` skeleton, which also lets Next prefetch it. Heavy code loads on use: the Remotion
  player only when Play is pressed, the command palette when the browser is idle.
- Added `kbar@1.1.0` (MIT, published 2026-12-08) for the Cmd+K palette; cmdk was rejected because
  its last release was March 2025.
- Undo: a decision shows at once, waits 5 s with Undo (or Z) on screen, then goes to the server
  through the same checks as the CLI. This gives undo for every decision without a backend reversal.
  Moving a slot is sent at once and its Undo moves the post back to the exact slot it had (new
  optional `to` on `reschedule`).
- New migration `packages/db/migrations/0015_console_indexes.sql` (0013 and 0014 are taken on
  main): indexes for the live fingerprint's `max()` reads and the board's per-row lookups.
- New db reads: `readShell` (fingerprint, heartbeat and "needs you" count in one call) and
  `readPaletteVideos`.
- Ported the other five screens into `src/screens/<name>/` with their own CSS file, and deleted the
  old monolithic page and `studio.css`. Smoke test now checks "Sameness" (the review name as shown)
  instead of the raw "sameness" key.
- First screenshot round. Critique: lanes looked like a uniform grid of identical boxes. Fix: only
  held cards are raised; every other lane reads as a list under hairlines, so what needs the
  operator stands out before a word is read. Also moved the idea score into the card's corner and
  made earlier/later appear on hover.
- Second round: brand-tab hairline doubled with section rules (removed); segmented control moved
  into the shared parts (Brain was missing its styles); graph edges now leave nodes from the facing
  side; raw hold name `stage_failed` showed on a card (now "A production step keeps failing");
  palette shortcut keys were spread across the row and the input showed a focus line (fixed);
  palette sections now order "Needs you" first. Controller used a 15 min heartbeat threshold while
  the rail used 30 min; both use 30 min now.
- Tests added: `apps/dashboard/test/today-model.test.ts` (lanes, totals, drop rules, plain words)
  and `packages/db/test/dashboard-reads.test.ts` (live fingerprint, shell counts, detail, palette,
  indexes). The detail test caught a real bug: history was sorted by the text form of the event id
  ("10" before "9"); fixed by ordering on `video_events.id`.
