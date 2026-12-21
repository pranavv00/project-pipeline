Implemented `@studio/publisher`, the database migration, supporting queries, and tests. All changes are in the working tree, uncommitted.

**Both verification gates passed.**

| Command | Result |
|---|---|
| `pnpm check` | Lint, typecheck and 408 tests passed |
| `pnpm test:pg` | 408 tests passed on PostgreSQL |
| Prettier | Passed |

### Simulation results

| Run | Platform | Expected | Posted | Held | Missed | Doubled |
|---|---|---:|---:|---:|---:|---:|
| Clean | YouTube | 14 | 14 | 0 | 0 | 0 |
| Clean | Instagram | 14 | 14 | 0 | 0 | 0 |
| Faults | YouTube | 14 | 14 | 0 | 0 | 0 |
| Faults | Instagram | 14 | 10 | 4 | 0 | 0 |

The four Instagram holds account for one unresolved timeout, one auth failure and two paused-account publications. The fault run used day 15 to drain the displaced YouTube slot.

### Integration notes

- Added migration `0006_publisher.sql`. No core contracts, state-machine files or earlier migrations changed.
- Defined `DeliveryPackage` and `prepareDelivery()` in the publisher. The latter adds a visible reconciliation reference before review.
- [Google’s current quota documentation](https://developers.google.com/youtube/v3/determine_quota_cost) confirms a separate upload bucket costing one unit per insert, with 100 uploads daily by default.
- [Meta Business Discovery](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery/) requires a separate Facebook Login grant.
- Instagram confirmation checks the returned media ID, permalink and timestamp. Independent unrestricted public visibility remains unverified.

The [full handoff report](packages/publisher/README.md) covers every changed file, schema and contract, official documentation findings, simulation commands, integration instructions and outstanding limitations.

**The live adapters have never been run against the real APIs.** All platform HTTP tests used stubs. No accounts were connected and nothing was published externally. Temporal and CLI wiring remain with the lead.