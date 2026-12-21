Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Other workers run at once. While you iterate, run only the test files you touch, and the full `pnpm check` once at the end. You cannot commit from your sandbox; leave changes uncommitted.

The fourth verification pass found defects, each proven by a test pinned with `it.fails` in a `*.verify4.test.ts` file. The report, with file and line for each, is `docs/reports/verify-m4.md`, section 3. For every finding you own: confirm it in the code, fix it at its cause, change that test from `it.fails` to `it` and see it pass. If a finding is wrong, say so with the evidence and leave its test pinned. Never weaken an assertion.


Goal: fix the verification findings in rendering: numbers 1, 5 and 10, and the duplicated frame in `beatFrameRange` from number 11.

This unit starts after the film-spine unit (`lf1-film-spine`) is merged, because both change `packages/render`.

## Yours

`packages/render/src/driver/checkpoint.ts`, `packages/render/src/thumbnails.ts`, `packages/render/src/reel/composition.tsx` (only `beatFrameRange`), the token loading in `packages/workflows/src/production/activities.ts` and `review/activities.ts` (the two `loadTokens` calls for number 10), and the pinned tests in `packages/render/test/checkpoint-and-thumbnails.verify4.test.ts` and the matching workflows test.

## Notes

- 1: a scene checkpoint key must include everything that changes how that scene renders, including its neighbours' transitions. Test that changing a neighbour's transition re-renders the scene and changing an unrelated scene does not.
- 5: thumbnails find the browser the same way the video driver does, fail fast with the same message when there is none, and have a time limit.

Finish with `pnpm check` and `pnpm test:render`.
