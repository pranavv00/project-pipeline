Read `docs/briefs/common-rules.md` before anything else and follow it.

Goal: a believable, fully simulated studio to look at. The dashboard is being rebuilt to the standard of a reference product whose screens show many pages, a busy day board, thousands of research items read, posted videos with view counts, and channel health. Our demo database has one brand and four held topics, so every screen looks empty. Build the data, through the real code paths, clearly marked as simulated.

## Yours

`packages/workflows/src/demo/` (new), `apps/cli/src/commands/demo-world.ts`, brand definitions and brain notes for the new demo brands under `brain/`, recorded source fixtures for them under `packages/agents/fixtures/http/` (new files only), and their tests. Not yours: everything else, including existing files in `packages/agents/src`.

## Build

1. **Five more demo brands**, six in all with "Tech in 24", each with its own niche, language mix, voice, look (design tokens that differ visibly: colours, fonts from what is bundled, component set), two posting slots per platform, sources and autonomy mode (use all three modes across them), and a small brain: audience, tone, competitors, what works, what to avoid. Read `docs/research/market-study.md` for niches worth choosing for an Indian audience. Each brand has one YouTube channel and one Instagram account, both fake and connected in `dry_run`. Rule 3: no two brands share a look or a niche.
2. **`pnpm studio demo-world [--days 14] [--reset]`**: builds the world in the operator's database by running the real orchestrations on a manual clock, not by inserting finished rows: research each day for each brand (recorded sources; write recordings so each source returns a realistic number of items, so the day's totals look like a working studio, in the low thousands across brands), then videos through production, review, publishing and measuring. Rendering a real video takes about 90 seconds, so render real videos only for the last day (at most one per brand, behind `--render`, default on) and for earlier days store a small real MP4 and real thumbnails made once per brand and style, so every card has a real picture. Fake platforms return plausible, varied view counts over the 24 hour, 72 hour and 7 day checkpoints, with a few clear outliers, so the learning code has something real to find.
3. **End state, at "now"**: for each brand, some ideas awaiting a decision, at least one video in production with a progress line, some held for a real reason (a failed review with scores, a paused account, a sensitive topic), several scheduled in upcoming slots, some posted today, and two weeks of measured history with lessons and a weekly report. One account paused by a health check, with the reason.
4. Everything it creates is `dry_run` and labelled simulated wherever a mode is stored. It refuses to run when `PUBLISH_MODE=live`. `--reset` removes only what it created. Running it twice does not duplicate anything.
5. It prints a summary: brands, items read per source, ideas ruled on, videos per state, posts per platform, lessons, and how long it took.

## Tests

The world builds on an empty database in a test (without real rendering), every video is in a legal state reached only through `applyVideoEvent`, nothing is marked live, a second run changes nothing, and `--reset` leaves the original demo brand's data intact.

Run it for real, then run `pnpm studio inbox`, `accounts` and `report --brand demo` and paste the output.
