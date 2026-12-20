Read `docs/briefs/common-rules.md` before anything else and follow it.

Goal: fix every bug the third verification pass and the robustness audit pinned in publishing, learning and the database rules. Each bug is an `it.fails(...)` test with a one-line comment saying what is wrong. Fix the source so the correct expectation holds, then change that `it.fails` to a plain `it`. Never weaken a test to make it pass.

## Yours

`packages/workflows/src/publishing/`, `packages/workflows/src/temporal/`, `packages/workflows/src/learning/`, `packages/workflows/src/pipeline/`, `packages/publisher/`, `packages/db/` (new migrations start at 0013), the operator CLI commands, `.env.example`, and the tests listed below. Not yours: `packages/agents`, `packages/workflows/src/production/` and `review/` (another worker is fixing those), `apps/dashboard`.

## The pinned bugs

In `packages/workflows/test/publishing.verify3.test.ts`, `learning.verify3.test.ts`, `packages/workflows/test/robustness-*.test.ts`, `packages/db/test/robustness-ownership.test.ts`:

1. High. When one platform's post is held and the other is confirmed, the video becomes `published` and the held post is never retried, and no operator command can act on it. Re-drive held, unsent publications once their cause clears (account active again, or an operator release per publication), even when the video is `published`. `inbox` must show them with an action that works. `simulate` must count a post that was never made as missed once its cause has cleared and it still did not go out, and `simulate --faults` must show the four held Instagram posts going out after the account is restored.
2. High. Publishing gives up silently when an activity keeps failing (3 attempts): the video is left in `reviewed` or `scheduled` with no hold and no alert, and the dispatcher never picks up an orphaned `scheduled` video. The activities are idempotent, so retry them without a limit or catch the failure and escalate to the operator; let a new run start after a failed one; let the dispatcher pick up `scheduled` videos with no open run. Prove it on a real Temporal test server.
3. An upload held as `unknown` is never looked up again. Schedule the 15-minute re-lookup so a post that appears late is adopted, confirmed and measured, and never sent twice.
4. An auth failure holds the account and the publication, but the parent video still ends `published` with nothing telling the operator one platform is missing. Make that visible wherever state is reported.
5. Only one open experiment per brand regardless of mode. Make it per brand and mode in a new migration.
6. The database trusts a lesson's declared evidence count. Enforce at least 10 distinct videos of stored evidence in the database itself.
7. Two different video ids can publish identical media to two of our channels. Refuse a publication whose media hash already went to another of our channels.
8. Secrets: token-shaped text inside valid reviewer prose can be stored in three tables. Redact at the write boundary, with the same redactor the logger uses.
9. An editor replay charges usage twice. If the fix is outside your files, say exactly where.
10. An attempt still in flight after 30 minutes is reconciled as stale; for Instagram this can leave a created container held as `unknown` and never published. Fix or prove it cannot happen.
11. `.env.example` lacks `GOOGLE_OAUTH_REDIRECT_URI` and `META_REDIRECT_URI`; `packages/workflows/src/publishing/publisher.ts` falls back to an empty redirect URI. Add both to `.env.example`, and fail with a clear message naming the variable instead of using an empty string.
12. Whatever else `docs/ROBUSTNESS.md` lists under "What remains" in your files, including the missing Temporal binding for the per-video production workflow id if it is still missing on `main` (check `packages/workflows/src/temporal/pipeline-*.ts` first; much of it landed after that audit).

Some pinned tests may already pass because a fix landed after they were written: for each `it.fails` in your files that now passes, confirm the fix is real and change it to `it`. After your work there must be no `it.fails` left for a bug in your files. If you believe a pinned expectation is wrong, do not change it: explain why in your final message.

Then run `pnpm check`, `pnpm test:temporal`, `pnpm test:stack` (Postgres on localhost:5432, MinIO on 9000), and by hand `pnpm studio simulate --days 14` and `--faults`, and paste the output.
