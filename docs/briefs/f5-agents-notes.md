Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

The machine is heavily loaded by other workers. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: independent reviews of Studio found three places where text from outside reaches somewhere it should not, or text we publish goes out unchecked. Close them.

The findings, with file and line, are in `docs/audits/thermo-bugs-security.md` (finding 8) and `docs/reports/verify-m3.md` (section 3, bugs 3 and 5, and the weak tests in section 2). Read both before the code. Then confirm each finding in the code yourself: a reviewer can be wrong, and if one is, say so with the evidence instead of changing code to satisfy it.

## Yours

`packages/agents/src/roles/` (not the recordings under `packages/agents/fixtures`), `packages/agents/src/runner/prompt.ts`, `packages/workflows/src/learning/brain.ts` and `report.ts`, `packages/core/src/log.ts`, and their tests.

Not yours, because other workers have unmerged changes there: `packages/agents/src/watch/`, `packages/agents/fixtures/`, `packages/workflows/src/review/`, `packages/publisher`, `packages/db/src/video-state.ts` and `reviews.ts`. Also not yours: `apps/dashboard`.

## Fix

1. **Everything from outside goes inside the data block (finding 8).** The analyst's `whyItWorks` and `gap`, recent topics and lessons reach the editor-in-chief's prompt outside the block that marks untrusted text (`packages/agents/src/roles/decide-topics.ts`). Text taken from the web, and text an earlier agent wrote from it, goes inside `dataBlock`. Check every role's prompt for the same thing, not only this one. The watching agent has the same fault (its prompt leaves out the untrusted-text preamble) but its file is not yours: say in your report exactly what should change there.
2. **Notes and reports are redacted (verification bug 3).** `syncLearningNotes` and the weekly report write topics and lesson text without `redact`, so a token-shaped string in a topic lands in the notes folder, which agents later read. Everything written under `brain/` and `.studio/brain/` goes through `redact`. The test `redacts token-shaped strings in video topics before writing brain notes or reports` in `packages/workflows/test/gate-secrets-audit.verify3.test.ts` is pinned as an expected failure: make it pass and change `it.fails` back to `it`. That file has other pinned tests that belong to other workers; leave those as they are.
3. **Tags and hashtags are checked like titles (verification bug 5).** The packager's validation covers titles, covers and the summary, not `tags` and `hashtags`, so an invented figure, a URL or bait passes there. Apply the same rules to both. The pinned test is `rejects invented numbers and URLs inside package tags and hashtags` in `packages/agents/test/reviewer-packager-audit.verify3.test.ts`.
4. **Tests that would not notice.** `docs/reports/verify-m3.md` section 2 marks these weak: log redaction (removing the `Bearer` pattern left the test green because other patterns covered for it) and the reviewer being given all three cover images (dropping them left both tests green). Test each redaction pattern alone, and assert that the reviewer's input carries all three images.

## Tests

One per fix, on behaviour: an instruction planted in a source item ends up inside the block, escaped, in every role's prompt, written as one table over all roles so a new role cannot be left out; a token-shaped topic redacted in the notes and in the weekly report, in both the live and the dry-run folder; a package with an invented figure, a URL or bait in its tags or hashtags refused with the reason.

## Report, in addition to the usual

For each finding: confirmed, or not a bug and why. The exact change needed in the watching agent's prompt.
