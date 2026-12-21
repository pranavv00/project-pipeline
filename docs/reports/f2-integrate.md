**All four failures are fixed. The merged tree is green.** All three requested commands passed, run sequentially. No test still asserts that an unsure review can be approved.

## Verification

### `pnpm check`

Lint and typechecking passed.

```text
 Test Files  73 passed (73)
      Tests  893 passed | 3 expected fail (896)
   Duration  154.11s (tests 90%, import 9%)

== ci passed
```

### `pnpm test:temporal`

```text
 Test Files  4 passed (4)
      Tests  12 passed (12)
   Duration  32.14s (tests 96%, import 4%)
```

### `pnpm studio simulate --days 14 --faults`

```text
instagram  recovered 4 held posts after account restoration
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0
```

**28 posts delivered, zero missed, zero doubled.**

## CLI messages

I ran the actual CLI against an isolated demo database containing a video with an unsure review.

**`inbox`**

```text
50efefcb-caf2-4954-bf0b-38a4ab7d16e5  Kestrel pricing  The reviewer was unsure. Approval is unavailable.
  I could not verify the scope of the price cut.
  Run the review again with pnpm studio release 50efefcb-caf2-4954-bf0b-38a4ab7d16e5 --to packaged && pnpm studio review --video 50efefcb-caf2-4954-bf0b-38a4ab7d16e5
  Send back with pnpm studio release 50efefcb-caf2-4954-bf0b-38a4ab7d16e5 --to <stage> (choose candidate, approved, scripted, planned, rendered)
  Reject with pnpm studio reject 50efefcb-caf2-4954-bf0b-38a4ab7d16e5 --reason "<reason>"
```

**`approve`** exited with code 1.

```text
Approval refused. The reviewer was unsure. Run the review again, send the video back, or reject it.
```

I also followed the suggested retry commands. The fresh review completed and reached the demo brand's normal approval gate.

```text
50efefcb-caf2-4954-bf0b-38a4ab7d16e5 packaged
HELD — awaiting_approval (needs_human) — Clear explanation of the hosted rate cut.
```

## Changes by file

| File | Change |
|---|---|
| `packages/workflows/src/review/activities.ts` | Checks the locked artifact's invalidation flag before storing a verdict. An in-place edit produces a `stage_failed` hold with no review. |
| `apps/dashboard/test/dashboard.test.ts` | Stores ten distinct measured videos per mode with confirmed publications, 24-hour and seven-day metrics, and matching lesson evidence. |
| `packages/core/src/video-state.ts` | Excludes approval from permitted release targets for unsure packaged reviews. |
| `packages/db/src/video-state.ts` | Refuses direct release to `reviewed` from an unsure hold, even with an older passing review. |
| `packages/db/src/dashboard.ts` | Includes the hold reason when calculating card actions. |
| `packages/workflows/src/publishing/operator.ts` | Enforces the stricter approval rule and returns an actionable refusal. |
| `apps/cli/src/commands/inbox.ts` | Displays explicit retry, send-back and rejection instructions. |
| `apps/dashboard/src/actions.ts` | Surfaces the specific approval refusal to the operator. |
| `apps/dashboard/src/board.tsx` | Labels the retry button “Run the review again”. |
| `apps/dashboard/test/dashboard.verify3.test.ts` | Rewrites both approval tests to verify refusal, unchanged hold, absent sign-off, blocked scheduling, permitted actions and retry. |
| `apps/cli/src/commands/publishing.test.ts` | Uses an exhausted review for the existing successful operator sign-off test. |
| `packages/core/test/video-state.test.ts` | Removes the old blanket approval expectation across all hold reasons. |
| `packages/db/test/db.verify.test.ts` | Uses an ordinary approval hold for the state-detail clearing test. |
| `packages/db/test/video-state.test.ts` | Verifies direct approval is refused and retry clears the hold. |
| `packages/workflows/test/robustness-gate.test.ts` | Verifies refusal and successful reassessment on a second review attempt. |

No database schema or migration changed. `releaseTargets` now accepts an optional hold reason, and dashboard hold reasons use the existing `HoldReason` type. Exhausted-review behaviour remains unchanged.

## Remaining `it.fails`

Exactly three remain, all pre-existing and outside the four requested fixes.

| Location | Reason |
|---|---|
| `packages/agents/test/packaging.verify3.test.ts:67` | The numeric evidence check misses invented figures written in Devanagari digits. |
| `packages/workflows/test/robustness-gate.test.ts:242` | The test expects a video-level hold when one destination loses authorization. The implementation allows the successful destination to settle while retaining the other destination's hold, consistent with the existing publishing decision. |
| `packages/workflows/test/robustness-production.test.ts:129` | Replaying the same editor activity can charge the agent budget a second time. |

`git diff --check` passed. All changes remain uncommitted in the working tree. I did not run the separate browser-render or real Postgres/MinIO suites. Publishing stayed in dry-run mode throughout.