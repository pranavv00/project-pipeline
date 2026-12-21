Finished the existing work and left it uncommitted. **`pnpm check` passed** across all 111 test files.

### Before and after

Reproduced with the embedded database and a closed object-store port.

```bash
DATABASE_URL= S3_ENDPOINT=http://localhost:19091 \
S3_ACCESS_KEY_ID=fixture S3_SECRET_ACCESS_KEY=fixture \
pnpm studio run-day --brand demo --approve-held
```

**Before**, all four ideas were approved and stopped with the same unexplained failure.

```text
Stopped on a failure: 4
  ... needs_human / stage_failed — production — stage_failed — Voicing the script failed after retries.
```

**After**, the command exits before research or approval.

```text
{"level":"warn","msg":"Mixed setup: embedded database with remote object store (S3_ENDPOINT)."}
Cannot reach object store at localhost:19091. Run pnpm stack:up or unset S3_ENDPOINT to use the local folder. AggregateError (ECONNREFUSED) — connect ECONNREFUSED ::1:19091 — connect ECONNREFUSED 127.0.0.1:19091
```

The test confirms that every video remains unchanged and repeated attempts produce one open alert.

**When storage fails after startup**, the persisted hold now reads:

```text
Voicing the script failed after retries. Cannot reach object store at 127.0.0.1:19092. Run pnpm stack:up or unset S3_ENDPOINT to use the local folder. connect ECONNREFUSED 127.0.0.1:19092
```

`produce --video <id> --verbose` also prints the underlying trace:

```text
Error: connect ECONNREFUSED 127.0.0.1:19092
    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:2084:16)
```

### Changes

| Files | Change |
|---|---|
| `pipeline/failure.ts` | Shared redacted error extraction, nested causes, aggregate errors, class/code fallback and recovery guidance. |
| `runtime.ts`, `storage/src/index.ts` | Database and bucket checks, service identification and mixed-setup warnings. |
| `production/{activities,orchestration,types}.ts` | Preserve causes and traces on production holds. |
| `review/{activities,orchestration,types}.ts` | Preserve packaging and reviewer failures through persisted holds. |
| `publishing/{activities,orchestration,types}.ts` | Include underlying diagnostics in publishing alerts. |
| CLI `run-day.ts`, `produce.ts`, `review.ts`, `demo-world.ts` | Check storage before writes, stop the day on an outage and expose verbose diagnostics. |
| CLI `inbox.ts`, `schedule.ts` | Display service alerts, traces and actionable Temporal failures. |
| `run-day.test.ts`, `orchestration.test.ts`, `review.test.ts` | Regression coverage for outages, redaction, retries, alerts and mixed setups. |

The retry wrapper already rethrows the original error, so it needed no change. The fix is in shared error extraction and persistence.

**Contracts:** Added optional storage health checks and optional diagnostic fields on workflow failures, events and alerts. No database migration or new table was needed.

Checked the [AWS SDK error-handling documentation](https://aws.amazon.com/blogs/developer/service-error-handling-modular-aws-sdk-js/) and [Node connection error documentation](https://nodejs.org/api/net.html#socketconnectoptions-connectlistener).

### Verification

- `pnpm typecheck` — passed.
- Focused Vitest runs — 40 passed.
- `pnpm check` — 1,739 passed, 3 expected failures, CI passed.
- `git diff --check` — passed.
- Closed-port CLI checks for Postgres, Temporal and object storage — passed.

[Before log](/tmp/e1-proof.flkwUu/before.log) · [After log](/tmp/e1-proof.flkwUu/after.log) · [Mid-run outage](/tmp/e1-proof.flkwUu/mid.log) · [Verbose output](/tmp/e1-proof.flkwUu/verbose.log) · [Full check](/tmp/e1-final-check)

**Limitations:** A completely unreachable database cannot persist an alert into itself. The CLI still reports the connection failure. I did not run a live Docker stack, browser rendering suite or live Temporal integration suite.