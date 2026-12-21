Implemented the publishing fixes. **`pnpm check` passed**, and both 14-day simulations finished with zero missed and zero doubled posts. Publishing remains in `dry_run`.

## Findings

| Finding | Verdict and resolution |
|---|---|
| 1. Late posts lost | **Partly confirmed.** Google documents that a past `publishAt` publishes immediately. The unreleasable refusal and unknown-outcome paths were real. Both are fixed. |
| 2. Publishing after a stop | **Confirmed.** YouTube now uploads privately without a scheduled time. The full guard runs again at the slot before making the video public. |
| 5. Transient health failures | **Confirmed.** Transient failures preserve account status, record the failed check and raise an alert after 24 hours. Exhausted quota leaves the account connected. |
| 6. Duplicate sends | **Confirmed.** A persisted lookup requirement survives quota moves, reconnects and operator releases. |
| 10. Long uploads | **Confirmed.** Resumable uploads now continue from the acknowledged byte offset across multiple interruptions. I chose this approach because it preserves upload progress on slow connections. |
| Verification bug 1 | **Confirmed.** Both platforms check the booked cover digest before delivery. The expected-failure test now passes normally. |
| Weak tests | **Confirmed.** I independently applied all five named mutations. Each caused its intended test to fail. I restored every mutation. |

## OAuth and quota

YouTube visibility changes use `videos.update` with `part=status`, costing **50 quota units**. The normal reservation now accounts for 102 units alongside the separate upload allowance.

`youtube.force-ssl` is part of normal consent. The optional title-edit grant has been removed.

**Existing YouTube accounts missing that scope must reconnect and grant it before publishing.** Health checks pause those accounts with a reconnect message, and the dispatch guard also refuses them.

Official references used were [videos.update](https://developers.google.com/youtube/data/reference/rest/v3/videos/update), [video privacy and scheduling](https://developers.google.com/youtube/data/reference/rest/v3/videos#status.publishAt), [quota costs](https://developers.google.com/youtube/data/determine_quota_cost), [resumable uploads](https://developers.google.com/youtube/data/guides/using_resumable_upload_protocol), [API errors](https://developers.google.com/youtube/v3/docs/errors), [playlist lookup](https://developers.google.com/youtube/v3/docs/playlistItems/list) and [Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server).

## Files and contracts

| Files | Changes |
|---|---|
| `publisher/src/service.ts` | Slot-time guard, private upload recovery, bounded reconciliation, cover verification and health checks. |
| `live.ts`, `fake.ts`, `http.ts` | Explicit visibility updates, resumable uploads, paginated lookup, private fake uploads and readable refusals. |
| `contracts.ts`, `vault.ts`, `budget.ts` | Added `makePublic`, verified cover bytes on jobs, refusal details, mandatory consent scope and revised quota accounting. |
| `scheduler.ts`, `simulation.ts` | Cover digest booking, reservation protection, visibility counts and Instagram preparation timing. |
| `db/src/publications.ts`, `0019_publish_timing.sql` | Added `cover_digest`, `private_id`, `cover_set` and `lookup_required` to publications. |
| `publishing/activities.ts`, `operator.ts`, `simulation.ts` | Recovery of private uploads, operator release and lookup-only rechecks. |
| `temporal/publishing-workflows.ts` | Extended delivery activity timeout to six hours for progressing uploads. |
| Six publisher and workflow test files | Added regression coverage, isolated guard tests and restored the swapped-thumbnail test. |

Legacy bookings without a cover digest fail closed. They require reviewed rebooking before delivery.

## Verification

`pnpm studio simulate --days 14`

```text
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0
```

`pnpm studio simulate --days 14 --faults`

```text
instagram  recovered 4 held posts after account restoration
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0
```

Targeted Vitest runs finished with 73 passed and 2 unrelated expected failures.

The single final `pnpm check` run printed:

```text
Test Files  89 passed (89)
Tests  953 passed | 7 expected fail (960)
== ci passed
```

Lint and typechecking passed across the workspace.

**Unverified:** Real YouTube and Instagram requests, OAuth consent, PostgreSQL concurrency, S3 delivery and Temporal server execution. Live adapter tests used mocked HTTP. Meta’s pagination documentation was inaccessible during this run.

All changes remain uncommitted in the working tree for the lead.