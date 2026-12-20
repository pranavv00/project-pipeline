Read `docs/briefs/common-rules.md` before anything else and follow it.

Goal: fix every bug the third verification pass pinned in production and review. Each bug is an `it.fails(...)` test with a one-line comment saying what is wrong. Fix the source so the correct expectation holds, then change that `it.fails` to a plain `it`. Never weaken a test to make it pass.

## Yours

`packages/workflows/src/production/`, `packages/workflows/src/review/`, `packages/render/src/driver/`, `apps/cli/src/commands/produce.ts` and `review.ts`, and the tests listed below. Not yours: `packages/agents` (another worker is in it), `packages/workflows/src/publishing/`, `temporal/`, `learning/`, `pipeline/`, `apps/dashboard`.

## The pinned bugs

In `packages/workflows/test/production-review.verify3.test.ts` and `packages/workflows/test/robustness-*.test.ts` (only the ones about production and review):

1. A video the reviewer sends back is never remade: production keys are fixed per video (`production:written`, `production:plan:0`, `production:complete:0`) and saved artifacts are reused, so after a send-back `produce` changes nothing. Put the rework attempt in every production key and redo the stage for that attempt. When you fix this, do not let a remake overwrite a stored file that a reviewed render record points to: storage keys must differ per attempt.
2. `produce` reports `rendered` while the stored video is still `approved`. Return the stored state.
3. A second production failure after an operator release is dropped because the hold key is always `production:hold`. Key the hold per attempt.
4. Review does not fail closed on unexpected errors: an error that survives retries leaves the video in `packaged` (or `rendered` for packaging errors) with no hold. Hold with a reason, as `produceVideo` does. Test both paths.
5. The reviewer's reasons never reach the stage that reworks: the writer gets `lessons: []`. Pass the failed checks and reasons of the latest send-back into the writer, scene planner and producer.
6. Packager and reviewer runs are not charged to the brand's daily budget. Pass the brand in the scope from the review activities. If the role functions in `packages/agents` need a new parameter for this, do not edit them: say exactly what is needed in your final message.
7. Rule 1: copied source wording in the package (title, summary, caption, thumbnail text) is not caught. Run the copied-wording check on the package in `packages/workflows/src/review/checks.ts`, and run the number check there too with Devanagari digits converted first.
8. `produce --topic X` twice makes two videos. Derive a key from brand, day and normalised topic and return the existing video.
9. Also: the scene cache key uses a fixed `"video-v1"` label, so changed component code or fonts reuse old clips. Make the key depend on a hash of what a scene's picture depends on. Clean up `.studio/scenes` entries that are no longer referenced.
10. Any production or review bug pinned in `docs/ROBUSTNESS.md` under "What remains" that falls in your files (review gate bypass through direct transitions, manual override and in-place edits; an editor replay charged twice if it is in your files).

After your fixes there must be no `it.fails` left for a bug in your files. If you believe a pinned expectation is wrong, do not change it: explain why in your final message.

Then run `pnpm check`, `pnpm test:render`, and by hand: `pnpm studio review-demo`, and produce one real demo topic twice.
