# u1 console design: work report

## Final report (u2, finishing pass)

### Today, before and after, and the take I chose

Before: a date, a sentence of totals, a second line of counts, seven brand tabs, two rows of
per-brand time chips with a dot legend, then five equal columns of cards (Ideas first). The eye
had nowhere to land. Screens: `/private/tmp/claude-501/s/263714943277/scratchpad/ui/new-today.png`
(the redesign as inherited) and `main`'s five-column board.

After (`apps/dashboard/docs/screens/today.png`, `today-phone.png`): the page says
"**7 things need you**" in large type, and the next decision fills the screen. Its video at 9:16
(cover frame, the real render plays on hover or tap), why it is held in plain words, the review
problems by name ("Facts 3/5"), two or three actions, and one line on what happens after
approving. The other decisions follow as rows with the same buttons. Everything else (ideas, being
made, booked, posted, next post) is one line, "Rest of today", that opens into a strip of video
covers and three short lists. The chip strip and its legend are gone. When nothing waits, the page
says "Nothing needs you" and, in one sentence, what happens next and when
(`today-empty.png`). Approving sends the cover flying into the day line, then the next item moves
up (`today-decided.png` shows the undo note mid-flight).

I built one take, not two. The second I considered (a full-bleed vertical reel you swipe through)
puts the video first but hides the queue size and makes the topic holds, which have no video
yet, awkward; the hero-plus-rows layout covers both with one structure. Simple won where they
conflicted: topics with no frame get no empty frame on the hero, only rows show a quiet mark.

Order of the queue: held posts first (already late), then held videos (next in line for a
slot), then topics (`urgency` in `screens/today/model.ts`).

**Being served on http://localhost:3210:** a production build of the final code in this
worktree, on a world re-seeded after the merge (six brands, 06:00 today). Nothing else runs on
3210; the dev server is stopped.

### What changed on each screen

- **Rail.** Today alone at the top, larger, with its count; the other five sit quieter below.
  The footer is the kill switch and one status line ("Publisher checked 5 min ago"); the server
  line appears only when the server stops answering. The design-system link moved to the
  palette (/design still works).
- **Today.** As above. Brand tabs became one menu beside the date. Review scores are named
  checks, not letters. Drag and drop is gone: it only re-asked for actions the buttons already
  give, and cost 106 kB. Keyboard: arrows or J/K move between decisions, A, X, V, Enter, Z, ?.
  The details panel (script, scenes, all six scores with reasons, history) is one click away.
- **Autopilot.** One table, a row per brand: research status, read, new, the sources that did not
  answer by name, ideas so far. One brand opens its sources and idea list. The
  `pnpm studio research --brand …` instruction is gone; the page says research runs by itself once
  a day per brand while the worker is on. I did not add a "run now" button: research is a full
  agent run, not one of the shared operator helpers, and running it inside the web server is a
  bigger change than this brief.
- **Brain.** No per-brand "Simulated · dry run" tags or zero counts: one dry-run sentence at the
  top, each brand says what it has ("2 measured posts") or "Nothing measured yet". No
  `PUBLISH_MODE=live` or `pnpm studio report` in the text. Notes open as a plain list; the graph
  is one click away.
- **Styles.** Each format's sample is the hero at 9:16 with a real still frame of the
  composition (fetched when the page is idle); name in large type, one sentence of shape
  ("45–75 seconds, vertical and wide, word by word captions"); pacing, parts and beats behind "How
  it is built".
- **Controller.** Now only health: channels healthy, the publisher's last check with what that
  means, alerts, one channels table, autonomy per brand. The duplicate decision queue is gone; the
  header links to Today with the same count the rail shows (before, Controller said 8 while Today
  said 10).
- **Accounts.** One table for all brands instead of six. No "No token in dry run" column; quota
  is a plain count until a limit is 70% used, then a meter. "Fake connected" is "Connected
  (simulated)". What going live needs is said once, behind a disclosure.
- **All screens.** Phone tables drop secondary columns (`wide-only`). Fixed a phone layout bug
  that pushed short pages down by up to 150 px (the app grid stretched the top bar's row).
- **System.** Muted and faint text are brighter (`--text-muted` #b5b4ac, `--text-faint`
  #a09f97), the smallest sizes went up (11 and 12 px). Raw colours outside the token sheet were
  moved into tokens. Overlays use the platform: `<dialog>` for dialogs and the phone drawer, the
  `popover` attribute for menus, one shared tooltip layer.

### Performance, before and after (production build, headless Chrome, median of 5)

| screen | JS kB before | JS kB after | gzip kB after (budget) | TTI ms before / after | next screen ms before / after |
|---|---|---|---|---|---|
| Today | 738 | 529 | 163 (170) | 32 / 25 | 48 / 25 |
| Autopilot | 589 | 483 | 148 (158) | 28 / 18 | 41 / 23 |
| Brain | 594 | 488 | 150 (158) | 27 / 28 | 26 / 27 |
| Styles | 590 | 485 | 148 (158) | 19 / 19 | 54 / 23 |
| Controller | 714 | 483 | 148 (158) | 29 / 25 | 39 / 31 |
| Accounts | 589 | 483 | 148 (158) | 30 / 27 | 61 / 37 |

JS is decoded bytes loaded before the load event (`test/perf.ts`); gzip is what the wire carries
(`test/budget.ts`). What limits each number: about 450 kB decoded (140 kB gzip) of every screen is
Next and React themselves, the floor without changing framework; Today's extra 46 kB is its
decision and palette code. TTI is DOMContentLoaded because no screen has a long task after first
paint. Screen-to-screen time is the server reading the embedded database and streaming the RSC
payload; on this loaded machine each run varies by about 10 ms. Removed for the JS cut: Radix
dialog, dropdown and tooltip (about 114 kB decoded) and dnd-kit (106 kB).

Budget: `pnpm --filter @studio/dashboard budget` (against a running build) prints each screen's
gzip first load and exits 1 when one is over; I checked that it fails by lowering Today's budget
to 100.

What the videos cost: nothing on first load. Renders use `preload="none"`, so a 2.8 to 5.9 MB
render downloads only when its hero is hovered or its play button pressed. Cover frames are the
real cost: the seeded frames are full-size PNGs of about 1.07 MB each, and Today loads one per
visible decision (the rest are lazy). A resized cover route is the obvious next cut; I did not
build it. Styles fetches the Remotion composition (about 400 kB decoded) when the page is idle to
draw its still frames; it is not in the first load.

### Checks run

- `pnpm check` from the worktree root after the merge: lint, typecheck, 93 test files, 975 tests
  passed (4 expected failures), "ci passed". Run once, before the last CSS-only fix to the phone
  layout and the report.
- New or changed tests: `test/tokens.test.ts` (no raw colour, font size or weight outside the
  token sheet; I checked it fails on a planted `#fff`), `test/contrast.test.ts` (now finds every
  text token in the sheet itself and checks it on all six surfaces, plain and under the hover
  wash, tone text on its tint over every surface, labels on every fill, rail text on every rail
  background, focus ring), `test/today-model.test.ts` (named low checks, the CLI's "Run the
  review again" wording, the slot summary). The drag tests went with drag and drop.
- Migration `0015_console_indexes.sql`: applied every migration but 0015, then all; the runner
  applied 0015 on top of 0020 and its indexes exist. Kept the number.
- Seed: re-seeded a fresh database after the merge with `apps/dashboard/test/seed-world.ts`; it
  ran without a gate error.
- Screenshots: 23 under `apps/dashboard/docs/screens/`, taken from the production build. I looked
  at Today (both sizes, decided, rejecting, detail, day open, empty at both sizes), the palette,
  and every other screen at both sizes. Shots that decide something press Undo after the capture,
  so taking them no longer changes the world (the inherited script approved a card each run).

### Dependencies

Removed: `@dnd-kit/react`, `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`,
`@radix-ui/react-tooltip`. Added: none. Kept: `kbar` 1.1.0 (palette, loaded on idle),
`lucide-react` 1.94.0.

### Carried over from main

On the lead's correction I committed a checkpoint (`5288d42`) and merged `main` (`6df2c25`).
Kept from `main`: "Approval refused." is shown as the helpers word it; `readBoard` passes the hold
reason to `releaseTargets` and reads a held post's reason from `delivery_holds`; `HoldReason`
typing; the unsure-review tests and the learning test data. Adapted to the new UI: the
unsure-review test renders Today's decision buttons and expects "Run the review again" and
"Package again", never "Approve video"; the dry-run test checks the new label comes before any
figure. `main`'s `board.tsx` change has no home (the file is gone); its wording lives in
`actionLabel`. Since the merge the changes are uncommitted again, as asked.

### Not done or not checked

- No second take at its own URL (reason above).
- Cover frames are not resized (1 MB each). Seeded thumbnails are reused across videos, so a
  cover may not match its title in the demo world.
- I did not test the hover preview, the flying cover or the popover menu in Safari or Firefox;
  only headless Chrome. The menu uses the popover API and React 19's toggle event.
- No live (in-browser) contrast audit across rendered pages; the contrast test covers the tokens.
- Screen readers were not tried. Focus order and the keyboard path were checked by reading the
  code and with headless key events, not by hand.
- `/design` still shows some parts the screens no longer use (time chips, lanes).
- The research "run now" control was not built (above).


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

### 2026-12-21: u2 finishing pass

- Measured the inherited build first (`perf.ts`, 589 to 738 kB JS per screen).
- Overlays moved to native `<dialog>`, `popover` and a shared tooltip layer; Radix and dnd-kit
  removed.
- Operator direction mid-pass ("too complex, make it simple and striking"): rebuilt Today around
  the next decision with its video as the hero, folded the rest of the day into one line, cut
  the rail and the other five screens down to what each is for.
- Lead correction: checkpoint commit, merge of `main`, re-seed, production build on 3210.
