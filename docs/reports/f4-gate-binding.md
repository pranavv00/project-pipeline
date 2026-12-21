**All five findings were confirmed and fixed.** The full `pnpm check` passed. Publishing remains configured for dry run.

## Findings and changes

| Finding | Result |
|---|---|
| Dry-run reviews clearing live posts | Confirmed. The publisher, state writer and database independently require a passing live-mode review by a live reviewer. |
| Reviews could be rewritten | Confirmed. Database triggers now reject both `UPDATE` and `DELETE`. |
| Approval bypass through a different hold reason | Confirmed. The stored verdict determines eligibility. Both CLI and dashboard refusal tests pass. |
| Another brand’s media digest | Confirmed. The database rejects cross-brand attachments on insert and update. |
| Unreviewed title and cover changes | Confirmed. Registration and application both validate the proposed changes against the cleared package. |

**The reviewer sees only the winning title and all three covers.** Consequently, title comparisons are refused. Cover comparisons remain available using two distinct reviewed cover keys.

## Files and contracts

- `packages/db/migrations/0020_gate_binding.sql` adds `reviews.mode`, `reviews.reviewer_kind`, append-only protection and publication binding checks.
- `packages/db/src/reviews.ts` persists and reads review provenance. `hasReviewOfCurrentPackage()` accepts a mode.
- `packages/db/src/video-state.ts` enforces independent passing evidence and explains live-review holds. `ApplyOptions` accepts a mode.
- `packages/publisher/src/contracts.ts` adds a mode argument to `approved()` and independently verifies the verdict and provenance.
- `packages/publisher/src/variants.ts` and `packages/workflows/src/results/activities.ts` enforce reviewed cover membership.
- `packages/workflows/src/publishing/operator.ts` prevents operator sign-off from overriding failed or unsure evidence.
- `packages/workflows/src/review/activities.ts` records provenance at the existing review-save call.
- The guide, results README, test fixtures and regression tests reflect these rules. Both requested expected failures are now ordinary passing tests.

## Existing databases

Migration 0020 preserves existing video states and review history. Legacy reviews receive `dry_run` mode and `unknown` reviewer provenance.

An existing `reviewed` video remains there until live scheduling encounters it. Without qualifying live evidence, it moves to `needs_human` with instructions to release it to `packaged` and run review again.

## Verification

Ran targeted `pnpm exec vitest run <paths>` commands during development, followed by exactly one full `pnpm check`.

```text
Test Files  89 passed (89)
Tests       945 passed | 6 expected fail (951)
== ci passed
```

Lint, typechecking and `git diff --check` passed. The six remaining expected failures are outside the requested fixes.

**Limitations:** I did not exercise real publishing, external APIs, standalone PostgreSQL or an upgrade of a populated production database. The review mode is captured when the assessment is saved. The earlier assessment checkpoint remains unchanged under the ownership restriction. Existing scheduler and send-path callers use the process publishing mode, so a forced dry-run publisher on a live host also faces the stricter review requirement.

All changes are uncommitted in the working tree.