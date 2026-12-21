Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Other workers run at once. While you iterate, run only the test files you touch, and the full `pnpm check` once at the end. You cannot commit from your sandbox; leave changes uncommitted.

The fourth verification pass found defects, each proven by a test pinned with `it.fails` in a `*.verify4.test.ts` file. The report, with file and line for each, is `docs/reports/verify-m4.md`, section 3. For every finding you own: confirm it in the code, fix it at its cause, change that test from `it.fails` to `it` and see it pass. If a finding is wrong, say so with the evidence and leave its test pinned. Never weaken an assertion.


Goal: fix the verification findings on the publish path, secrets, learning, collectors and `run-day`: numbers 4, 7, 8, 13, 14 and 15, and the minor observation that `approved()` and `hasReviewOfCurrentPackage()` are called without the publish mode in `packages/publisher/src/service.ts`, `scheduler.ts` and `packages/workflows/src/publishing/operator.ts`.

## Yours

`packages/publisher/src/`, `packages/workflows/src/publishing/`, `packages/workflows/src/learning/`, `packages/core/src/log.ts`, `packages/db/src/alerts.ts`, `packages/agents/src/scout/collectors/`, `apps/cli/src/commands/run-day.ts`, and their tests, including the pinned tests in `packages/publisher/test/resumable-and-binding.verify4.test.ts`, `packages/db/test/alerts-and-experiments.verify4.test.ts`, `packages/core/test/footage-and-redaction.verify4.test.ts` (the redaction tests only), `packages/agents/test/collectors-audit.verify4.test.ts`, `apps/cli/test/edit-and-run-day.verify4.test.ts` (the run-day test only) and the matching tests in `packages/workflows/test/footage-and-review-audit.verify4.test.ts` (numbers 7 and 13 only). Not yours: footage, captions, meaning, render, review.

## Notes on the fixes

- 4: the resumable upload needs a cap on requests and a total deadline that grows with the file, and treats a stall as a retryable failure.
- 7: a held YouTube publication with a `private_id` is an upload that exists. Releasing the video for rework must not cancel it or lose the id; say what happens to it instead.
- 8: add patterns for Telegram bot tokens and the collector cookies (`ct0`, `li_at`, `auth_token`), and make `raiseAlert` redact the message and payload before storing.
- 13: three learning defects, each in the report.
- 14: validate every collector target, not only video ones.
- 15: decide whether `stale_topic` is a broken step or a decision. A topic that went stale while held is a decision the operator can make (release or reject), so keep exit 0, and make the test and `docs/guide/operating.md` agree; if the code says otherwise, say why.

Finish with `pnpm check` and `pnpm test:temporal` if you touched workflows code they cover.
