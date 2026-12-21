Implemented the Results backend, scheduler advice, YouTube variant tests and CLI. **`pnpm check` passed** with 910 tests passing and 3 expected failures across 78 files.

### What changed

| File | Changes |
|---|---|
| `packages/db/migrations/0018_results.sql` | Added per-brand scheduling preferences, publication slot rules and evidence counts, and persistent variant tests. |
| `packages/db/src/results.ts` | Added `postResults`, `brandResults` and `setResultSlots`. Returns unformatted rows, best and worst posts, and daily and weekly totals. |
| `packages/publisher/src/scheduler.ts` | Prefers an eligible advised hour among configured slots. Preserves quota checks and records the selection rule. |
| `packages/publisher/src/{variants,contracts,live,fake,budget,vault,index}.ts` | Added YouTube metadata updates, optional title-edit authorization, simulated variants and quota accounting. |
| `packages/workflows/src/results/` | Added deterministic test orchestration, persistent activities, paired comparisons, tests and integration documentation. |
| `apps/cli/src/commands/results.ts` | Added the Results table and per-brand scheduling opt-out. |
| Package export and command indexes | Registered the new queries, workflow contracts and CLI command. |

Dashboard and learning files are unchanged.

### Run it

```bash
pnpm studio results --brand demo
pnpm studio results --brand demo --slots off
pnpm studio results --brand demo --slots on
```

The local demo database was empty. I also ran the command against an isolated demo with confirmed posts. An excerpt from that run follows.

```text
Tech in 24 · dry_run
Title          Platform    Age     Views  Views per hour  Multiple
Daily tech 10  instagram   128.3h  —      —               —
Daily tech 10  youtube     130.8h  720    10.00           1.82x
Daily tech 9   instagram   152.3h  —      —               —
Daily tech 9   youtube     154.8h  648    9.00            1.64x
```

### Decisions and API constraints

- Multiples require ten comparable observations at the same checkpoint, platform, brand and publication mode.
- Posting advice follows the existing learning rule of two eligible bands with at least ten posts each and different medians.
- Variant conclusions require ten distinct videos. Results store the sample size, mean paired difference and sample standard deviation. The second variant remains applied after measurement.
- YouTube charges [50 units per title or thumbnail update](https://developers.google.com/youtube/data/determine_quota_cost). [Title updates](https://developers.google.com/youtube/data/reference/rest/v3/videos/update) require additional authorization and are blocked during YouTube’s own title experiment. [Thumbnail updates](https://developers.google.com/youtube/data/reference/rest/v3/thumbnails/set) require processed Shorts. Instagram caption and cover changes are excluded.

### Verification

All seven new focused tests passed, including the promise-string scan, mode isolation, scheduler threshold, concurrent-test refusal and quota ledger checks.

```text
Test Files  78 passed (78)
Tests       910 passed | 3 expected fail (913)
== ci passed
```

Live API calls were verified through injected HTTP responses only. Real accounts, real Postgres and Temporal execution remain unverified. The variant workflow is exported for callers to supply their timer.

All changes remain uncommitted in the working tree.