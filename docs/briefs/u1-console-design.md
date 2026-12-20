Read `docs/briefs/common-rules.md` before anything else and follow it.

Goal: Studio's operator console must be as good as, and better finished than, the product in the owner's reference reel. The owner's words: it must be the best, most polished product. You are setting the design of the whole console and finishing its most important screen. Five more designers will then build the other screens on top of what you make, in parallel, so what you leave must be easy to build on.

## The reference

- The reel: `/Users/apple/Downloads/Video-79752.mp4` (132 seconds, a phone filming a laptop). One frame per second is in `/Users/apple/Developer/Next Startup/piepline/.studio/reference/all/` as `s001.jpg` to `s132.jpg` (read-only; look at them, many are blurred, so look at several per screen). The day board is roughly frames 20 to 38, Autopilot 39 to 52, Brain 53 to 77, Styles 78 to 84, Controller 85 to 99, the results grids 3 to 19.
- `docs/REEL-ANALYSIS.md`: a careful written reading of every screen, sections 2 and 4. Read all of it.
- What it looks like: a dark app, a muted plum left navigation rail with a white selected item, large date heading with one sentence of totals, rounded filter pills, rows of small rounded time chips per page, card columns with coloured counters, a "Server online" footer in the rail.

We match what the reference product does and how it feels to use, and then exceed it in finish. We do not copy its name, logo, or wording. Studio is our own product with its own identity.

## Yours

`apps/dashboard/` (all of it) and `packages/db/src/dashboard.ts` with its tests. Not yours: other packages. A worker is building `pnpm studio demo-world`, which will fill the database with six simulated brands and two weeks of history; until it lands, extend `apps/dashboard/test/` seed helpers so you can see full screens, and keep empty states good.

## Build

1. **Look before you design.** Build the dashboard, seed it, and take real screenshots of every current screen at 1440 by 900 and 390 by 844 with headless Chrome (the previous worker drove Chrome through its debugging protocol; a headless shell is cached by Remotion under `node_modules/.remotion` or use the installed Chrome). Put the reference frames next to them. Write down, for yourself, what is weak.
2. **A design system**, in `apps/dashboard/src/ui/`: tokens as CSS custom properties (colour, type scale, spacing, radius, elevation, motion durations and easings), dark theme first, with real contrast (WCAG AA for text). One typeface for interface and one for figures, bundled locally, with tabular figures everywhere numbers line up. Then the parts every screen needs: app shell with the navigation rail (screens, brand filter, mode badge DRY RUN or LIVE, kill switch, worker and server status in the footer), page header (title, one sentence of totals, last updated), pills and filter bar, card, lane, badge and status dot with a fixed meaning per colour used the same way everywhere, stat tile, table, time chip, button set, menu, dialog, toast, empty state, skeleton, tooltip. Split the CSS so each screen owns one file and shared parts live in `ui/`; the current single `studio.css` must not remain the place everything goes.
3. **A page at `/design`** that shows every token and part in every state, so the next designers can see what exists.
4. **The Today screen, finished.** Date heading with one sentence of totals ("3 need you, 1 being made, 6 scheduled, 2 posted today"), brand filter pills that persist in the URL, the strip of each brand's slots per platform as time chips with their status, and five lanes (Ideas, Needs you, Being made, Scheduled, Posted today) whose cards show the reason to act without opening them: source and score on an idea, the progress line on a video being made, review scores on a held video, thumbnail and exact time on a scheduled one, thumbnail, links and first numbers on a posted one. Videos and platform publications counted separately. Actions on the card (approve, reject with reason, move earlier or later, run review again) through the existing server actions and the shared operator helpers, optimistic with rollback and a toast. Dragging a card to another lane may request a permitted action and never sets state directly; if it is not permitted the card returns and says why. A detail panel that opens beside the board: the script, the scenes, the playable video, the review with its six scores and reasons, the history of events. Keyboard: every action reachable, arrow keys move between cards, a visible focus ring, a shortcuts sheet on `?`.
5. **Motion with restraint**: cards moving between lanes, new items arriving, numbers changing. 150 to 250 ms, no bounce, and all of it off under `prefers-reduced-motion`.
6. **Live updates**: the board refreshes itself when the database changes (polling or server-sent events), without losing scroll position, focus or a half-typed reject reason, and shows "updated 12 s ago".
7. Loading, empty, error and stale states for everything. Works at 390 px wide and at 1920.
8. Leave the other five screens working inside the new shell, restyled by the system as far as that goes without redesigning them.

## Proof

Take screenshots of Today (full board, a card being acted on, the detail panel, the empty state, 390 px) and of `/design`, save them under `apps/dashboard/docs/screens/`, and look at each one critically against the reference frames: alignment, spacing rhythm, contrast, truncation, what the eye lands on first. Fix what is off and take them again. Repeat until you would put your name on it. Then `pnpm check`, `pnpm --filter @studio/dashboard build`, and the smoke run.

Final message, in addition to the common rules: a short guide for the next designers (where tokens and parts live, how a screen is structured, how to take screenshots, the conventions to keep), and an honest list of what still falls short of the reference or of your own standard.
