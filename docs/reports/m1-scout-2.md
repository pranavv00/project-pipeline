Implemented all six changes. **Both test suites pass with 93 tests each.** Changes are uncommitted in the working tree.

### Verification

| Check | Result |
|---|---|
| `pnpm run ci` | Passed lint, typecheck and 93 tests |
| `pnpm test:pg` | Passed 93 tests against localhost Postgres |
| `git diff --check` | Passed |
| Demo fixture replay | 46 fetched, one past repeat rejected, one duplicate folded, 44 ranked |

All seven failure categories were tested offline.

### Files changed

| File | Changes |
|---|---|
| `db/migrations/0004_scout_polls.sql` | Poll history, outcome constraints and dashboard lookup index. |
| `db/src/candidates.ts` | Poll queries, insert-versus-refresh detection, verdict-aware scoring, lock holder details and SQL readability. |
| `db/test/candidates.test.ts` | Same-brand and other-brand lock refusals, race and expiry coverage. |
| `scout/types.ts` | Extended source and scout reports. |
| `scout/breaker.ts` | Persists every poll outcome and candidate update before scoring. Categorizes failures safely. |
| `scout/http.ts` | HTTP failure classification and safe JSON decoding. |
| `scout/scout.ts` | Pending-only ranking and score-ordered duplicate folding. |
| `scout/sources/rss.ts` | Preserves failure categories when all feeds fail. |
| `scout/sources/reddit.ts`, `scout/embeddings.ts` | Safe JSON decoding and documentation. |
| `scout/scoring.ts`, `sources/{hackernews,index,instagram,youtube}.ts` | Exported-function documentation. |
| `agents/test/scout.test.ts` | Poll history, dashboard totals, failure categories, approved-item refresh, duplicate folding and persistence before scoring failures. |

### Contract changes

- `SourceReport` adds `newItems`, `refreshedItems` and nullable `errorCategory`.
- `ScoutReport` adds `duplicatesFolded`. `ranked` contains pending candidates only.
- `listScoutPolls` and `scoutSourceSummary` provide the dashboard queries.
- `upsertCandidate` returns `isNew`. `saveScores` returns the current verdict or `undefined` for stale observations.
- `tryLockTopic` returns `{ acquired: true }` or `{ acquired: false, holder: { brandId, topicKey, sameBrand } }`. An existing same-brand lock is a refusal. Invalid expiry raises `RangeError`.
- `pollSource` persists observations and returns them alongside its existing report and items.

**Implementation choices:** Poll days use the brand timezone. Skipped and unconfigured sources receive history rows. Duplicate folding uses the existing cosine-distance threshold of `0.2`, with stable source order breaking score ties. Rejection reasons identify the winning candidate by ID.

No requested work remains undone. Live external APIs were not exercised. Migration `0002_scout.sql` and files outside the assigned scope remain untouched.