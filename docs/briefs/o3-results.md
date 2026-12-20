Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

The machine is heavily loaded by other workers rendering video. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: the operator decided that Studio works toward views it cannot promise (`PROGRESS.md`, decisions: "a results screen with views per hour and outlier multiples, posting times chosen from results, and title and cover tests"). You are building the data and the logic behind that. The screen itself belongs to the dashboard designers; you give them the queries.

## Read as well

`packages/workflows/src/learning/` (metrics at 24 hours, 72 hours and 7 days, verdicts against the brand's median, lessons, slot advice, experiments), `packages/db/src/metrics.ts` and `lessons.ts`, `packages/publisher` (the scheduler and how it picks a slot; the adapters' stats call; `README.md` there), `docs/research/market-study.md` section 6 (what the evidence on posting times does and does not support), and `docs/REEL-ANALYSIS.md` section 2B (the views-per-hour and multiple badges on the reference tool's output grid).

## Yours

A new `packages/workflows/src/results/`, a new `packages/db/src/results.ts`, `packages/db/migrations/0018_results.sql`, additions to the scheduler in `packages/publisher` for choosing a slot from results, a new `apps/cli/src/commands/results.ts`, and their tests.

Not yours: `apps/dashboard`. Other workers have unmerged changes under `packages/workflows/src/learning/`; add beside it, do not rewrite it.

## Build

1. **Per-post results.** For every confirmed post: views, age, views per hour over the latest interval, and its multiple against the brand's own median at the same age on the same platform. Say in a comment exactly how each number is computed and when it is not shown (too young, too few posts to have a median). A simulated post and a real one never share a median or a list.
2. **Queries for a Results screen**: a brand's posts newest first with those numbers, the best and worst against the median, and totals per day and per week. Plain rows the dashboard can render; no formatting.
3. **Posting times chosen from results.** The learning stage already produces slot advice with a sample size. Make the scheduler use it: with at least 10 posts of evidence behind a time band it prefers that band's slot; with less it keeps the brand's configured slots. Each publication records which rule chose its slot. The operator can turn this off per brand.
4. **Title and cover tests.** One video, two titles or two covers, shown one after the other through the official API (a title or thumbnail update), each for the same length of time, compared on views per hour. One test at a time per brand, no conclusion before 10 videos, and the result stored with its sample size and spread. Check the current YouTube Data API docs for what updating a title or thumbnail costs in quota and whether anything forbids it; Instagram captions and covers cannot be changed this way, so say so and leave Instagram out. In `dry_run` the fake platform plays both variants.
5. **`pnpm studio results --brand <slug>`** prints the table: title, platform, age, views, views per hour, multiple.
6. Nothing anywhere states or implies a number of views the system will reach. A test greps the user-facing strings you add for promises.

## Tests

The numbers on a fixed set of posts worked out by hand; a young post and a brand with too few posts showing no multiple; simulated and real never mixed; the scheduler preferring an advised band at 10 posts and ignoring it at 9; a title test alternating variants, refusing a second concurrent test, and withholding a verdict under 10 videos; the quota cost of a variant change recorded in the ledger.
