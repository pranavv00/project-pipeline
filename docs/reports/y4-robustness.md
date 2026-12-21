Audited the merged tree at `8e4526d`. **25 requirements are Done, 6 are Part, and 1 is a Gap.**

[**docs/ROBUSTNESS.md**](docs/ROBUSTNESS.md) contains the full evidence table, links to named tests, reproduction details and what would close each gap.

Added 53 test cases across seven files, including 15 confirmed expected failures and one Temporal TODO. No source files, contracts or schemas changed.

## Test results

| Command | Result |
|---|---|
| `pnpm check` | **Passed** — 810 passed, 15 expected failures, `== ci passed` |
| `pnpm test:stack` | **Passed** — 816 passed, 15 expected failures |
| `pnpm test:temporal` | **Passed** — 8 passed, 1 TODO |
| `pnpm test:render` | **Failed** — 1 passed, 3 skipped |

The production render generated both MP4s successfully on retry. The separate stills suite failed during Chrome startup because macOS denied Mach port registration. Its three tests remain unverified.

Both 14-day CLI simulations also ran successfully.

```text
$ pnpm studio simulate --days 14
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0

$ pnpm studio simulate --days 14 --faults
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 10  held 4  missed 0  doubled 0
```

## Finished robustness table

The [full table](docs/ROBUSTNESS.md#scope-and-evidence) includes the exact test file and test name for every row.

| Requirement | Status | Finding |
|---|---|---|
| Activity idempotency | Part | Editor replay charges usage twice |
| Publish key and duplicate refusal | Done | Concurrent and late duplicates refused |
| Unknown upload outcome | Done | Channel lookup precedes retry |
| Quota and rate limits | Done | Moves to the next slot |
| Auth failure | Part | Account and publication held, parent video becomes published |
| Scene checkpoint and resume | Done | Retry starts at scene two without repeating scene one |
| Hung render deadline | Done | Real worker killed, operator hold persisted |
| Research workflow ID | Done | One execution per brand-local day |
| Publishing workflow ID | Done | Duplicate starts join the same execution |
| Production workflow ID | **Gap** | Temporal starter and worker binding absent |
| Agent token and time budgets | Done | Both limits stop production |
| Research circuit breakers | Done | Healthy sources continue |
| Untrusted text, tools and Zod | Done | Injection guards and retries exercised |
| Sensitive topics | Done | Six categories across all three autonomy modes |
| Media preflight | Done | Real files checked before dispatch |
| Fonts, pronunciation and numbers | Done | Devanagari, dictionary, lakh and crore verified |
| Six-hour account health | Done | Two consecutive scheduled executions on a real worker |
| Kill switch and autonomy | Done | Pause, release and default approval verified |
| Secrets and redaction | Part | Valid reviewer prose can leak token-shaped text into three tables |
| Single state writer | Done | Source scan and database trigger |
| Three review send-backs | Done | Fourth failure escalates |
| Fail closed | Part | Direct transitions, manual override and in-place edits expose bypasses |
| Ten-video lesson evidence | Part | Application validates evidence, SQL trusts declared count |
| Cross-channel isolation | Part | Different video IDs can reuse identical media |
| Originality and transcript isolation | Done | Copy rejection and writer input projection |
| Official platform adapters | Done | Real adapter logic with recorded HTTP responses |
| Account-token isolation | Done | SDK environment and agent requests checked |
| Dry-run default | Done | Explicit live selection required |
| Slots and freshness | Done | Quota and 30-minute gate exercised |
| Public confirmation | Done | Fifteen-minute checks and recovery |
| Performance checkpoints | Done | 24 h, 72 h and seven days |
| Fourteen-day simulation | Done | Zero missed and duplicate posts |

## Files added

| File | Coverage |
|---|---|
| [robustness-ownership.test.ts](packages/db/test/robustness-ownership.test.ts) | Publication ownership and lesson evidence constraints |
| [robustness-gate.test.ts](packages/workflows/test/robustness-gate.test.ts) | Review failures, stale evidence, operator bypasses, auth, cross-channel reuse and token leakage |
| [robustness-health.temporal.spec.ts](packages/workflows/test/robustness-health.temporal.spec.ts) | Six-hour worker execution and missing production workflow |
| [robustness-preflight.test.ts](packages/workflows/test/robustness-preflight.test.ts) | Platform-specific checks using real FFmpeg files |
| [robustness-production.test.ts](packages/workflows/test/robustness-production.test.ts) | Sensitivity, budgets, pronunciation and activity replay |
| [robustness-render.test.ts](packages/workflows/test/robustness-render.test.ts) | Crash recovery and actual process termination |
| [robustness-secrets.test.ts](packages/workflows/test/robustness-secrets.test.ts) | Agent requests, logs and every public database table through measurement |
| [ROBUSTNESS.md](docs/ROBUSTNESS.md) | Evidence matrix, results and remediation list |

The most urgent findings are the review bypasses, token leakage and identical-media reuse across brands. I reproduced the expected failures as ordinary failing assertions before marking them `it.fails`.

The health test uses Temporal schedule backfill and a manual clock. No live uploads, paid agents, real credentials or manual dashboard checks were used.

All changes remain uncommitted in the working tree.