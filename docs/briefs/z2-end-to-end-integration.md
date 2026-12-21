Goal: Studio's last open milestone is one command that takes the demo brand's real research topics from research to a measured dry-run post. That work is finished on its own branch and passes there, but seven tests fail once it is merged with the other units that landed on `main` today. Make the merged tree pass without weakening what any test proves, then run the real command once and show it works.

## Where you work

The worktree `/Users/apple/Developer/Next Startup/piepline-wt/z1-demo-end-to-end`, branch `wt/z1-demo-end-to-end`. Its head is a merge of today's `main` into the branch, with five conflicts already resolved by the lead. Work only there. The main checkout at `/Users/apple/Developer/Next Startup/piepline` is read-only for you. Leave your changes uncommitted; the lead checks and commits them. Do not push.

## Read first

- `docs/briefs/common-rules.md` and `docs/BRIEF.md` for the product's rules.
- `docs/briefs/z1-demo-end-to-end.md`, the brief this work was built to, and `docs/reports/z1-demo-end-to-end.md` in the worktree, which holds the notes of the three agents who worked on it.
- `PROGRESS.md`, sections "Review findings" and "Decisions", for what the other units changed today.
- The failing run: `/Users/apple/Developer/Next Startup/piepline/.studio/runs/merge-z1.failures.log` (the full `pnpm check` output on the merged tree).

## The seven failures

Each of these passed on this branch before the merge, and `main` passes without this branch. So every one is two units meeting. The lead's reading of each is a lead to check, not a finding; confirm it in the code before acting on it.

1. `packages/workflows/src/demo/world.test.ts`, both tests: videos of the demo world stop in production with "Writing the script failed after retries. writer agent unavailable: offline is not ...". This branch removed the writer's generic offline fallback on purpose: with no recorded answer for a topic, the video stops. The demo world (`packages/workflows/src/demo/`, merged today) builds six simulated brands with months of history and seems to have depended on that fallback. Decide how the demo world should get its scripts under the new rule, and say why. Do not bring the generic fallback back for real runs.
2. `apps/cli/src/commands/run-day.test.ts`, "takes the whole demo slate from research to measured offline on recorded agents", and `apps/cli/src/commands/operator-audit.verify3.test.ts`, "run-day --approve-held never publishes a video without a stored review and never approves sensitive_topic" (exit code 1, expected 0). Something in these runs now stops as a broken step. One lead: this branch made the writer's and the reviewer's recording key include the feedback or lessons text, and a fix merged today changed how notes and source-derived text are wrapped in every role's prompt, so recordings made on this branch may no longer be found. Find out what actually stops and why.
3. `packages/workflows/test/production-review.verify3.test.ts`, "remakes a video the reviewer sent back to the writer and moves it to rendered again" (expected 4, got 6), and `packages/workflows/test/robustness-render.test.ts`, "resumes production at scene two after a crash without repeating the first clip or still" (expected 2, got 3). These count things production writes. Find out what the extra items are and which unit added each. If they are legitimate, the expected number must follow from the design, and the test should say what it is counting. If something is being written twice, that is a bug: fix it.
4. `packages/workflows/src/production/text-metrics.test.ts`, "fails a headline cut off mid-phrase and a caption that breaks a word across lines": it expects the break `CONNECTIO / N` and gets `CONNECTI / ON`. The video-styles unit merged today changed fonts or layout, so the word wraps one letter earlier. The check still catches the broken word. Make the test assert the behaviour (a word broken across lines is reported, naming the word) and not the exact letter where it wraps.

## Rules for the fixes

- Do not weaken an assertion to make a test pass. If a test asserted an accident, replace it with what the code's user can observe, and say so in the test.
- Keep this rule the lead added in `apps/cli/src/commands/run-day.ts`: `run-day` exits non-zero only when a step broke (`stage_failed`, `reviewer_unavailable`, `budget_exceeded`, `publish_unconfirmed`) or the command threw. A video held for the operator to decide is the gate working.
- If the same cause is behind more than one failure, fix it once, at the cause.
- If you find a real defect in a unit that is already on `main` (the demo world, the styles, the fixes), fix it here and say so plainly in your report; the lead will carry it.

## Proof

1. `pnpm check` from the worktree root passes. Run it once at the end; while you iterate, run only the test files you touch.
2. Then run the real command once on a fresh embedded database: `DATABASE_URL= pnpm studio run-day --brand demo --approve-held`. It renders four videos and takes about fifteen minutes. Paste what it printed. The milestone is met when the demo topics reach `measured` with confirmed dry-run posts on both platforms and nothing is held for a missing recording. If a topic stops, say which, where and why; do not hide it.
3. Run `pnpm studio inbox` afterwards and paste it.

## Report

Put it at the top of `docs/reports/z1-demo-end-to-end.md` in the worktree and return it. For each of the seven failures: the cause you confirmed, what you changed, and whether the lead's reading was right. Then the `pnpm check` result, the output of the real run, any defect you fixed in another unit, and what you did not check.
