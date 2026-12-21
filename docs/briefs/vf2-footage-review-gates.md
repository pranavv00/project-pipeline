Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Other workers run at once. While you iterate, run only the test files you touch, and the full `pnpm check` once at the end. You cannot commit from your sandbox; leave changes uncommitted.

The fourth verification pass found defects, each proven by a test pinned with `it.fails` in a `*.verify4.test.ts` file. The report, with file and line for each, is `docs/reports/verify-m4.md`, section 3. For every finding you own: confirm it in the code, fix it at its cause, change that test from `it.fails` to `it` and see it pass. If a finding is wrong, say so with the evidence and leave its test pinned. Never weaken an assertion.


Goal: fix the verification findings in footage mode and the review gates: numbers 2, 3, 6, 9, 11 and 12, and the minor observation that `[ref ...]` markers reach the reviewer in caption and description.

This unit starts after the footage-polish unit (`p1-footage-polish`) is merged, because both change `packages/core/src/meaning/` and `captions/`.

## Yours

`packages/workflows/src/footage/`, `packages/workflows/src/review/`, `packages/core/src/meaning/`, `packages/core/src/captions/`, `packages/core/src/footage.ts` (only `madeOfSpoken`), `packages/media/src/footage/`, `apps/cli/src/commands/edit.ts`, `packages/workflows/src/publishing/operator.ts` (only `operatorActions` for number 9), and the matching pinned tests.

## Notes

- 3 is the most serious: every package text the viewer sees (title, cover text, description, tags, hashtags) goes through the unspoken-number check and the copied-wording check, for footage and generated videos alike.
- 6: `--correct` may release only an `operator_correction` hold; a `sensitive_topic` hold is never released by a transcript correction. `--words` and `--correct` together is an error.
- 12: footage objects are stored under the brand and the video.
