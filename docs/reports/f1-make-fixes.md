Resumed the existing work, preserved the partial edits, and completed the fixes within the assigned files. All production and review pins in scope now run as ordinary tests.

**`pnpm check` passed. All four render tests passed with a macOS browser workaround.**

### Changes

| File | Fix |
|---|---|
| `production/activities.ts` | Attempt-specific artifacts, events, holds and storage keys. Reviewer feedback reaches the writer, planner and producer. |
| `production/local.ts` | Recovers the current rework attempt, returns persisted state and deduplicates normalized topics by brand and day. |
| `review/activities.ts` | Charges both agent roles to the brand, redacts reviewer output, blocks unsure approvals and detects package edits during assessment. |
| `review/checks.ts` | Checks package wording and numerical claims, including Devanagari digits. |
| `review/orchestration.ts`, `types.ts` | Holds videos when packaging or review exhausts retries. |
| `driver/checkpoint.ts`, `index.ts` | Fingerprints component code and fonts, preserves crash recovery and removes completed scene checkpoints. |
| `apps/cli/src/commands/produce.ts` | Reports the actual stored state. |
| Production, checkpoint and verification tests | Converted fixed pins to ordinary assertions and added regression coverage. |

No database schema changes or edits to `packages/agents` were needed. The activity contracts now support production feedback, review failure details and a package-content hash. The local production result supports additional persisted video states.

### Verification

| Command | Result |
|---|---|
| `pnpm typecheck` before editing | Passed |
| `pnpm check` | 72 files passed, 860 passed, 20 expected failures |
| `pnpm test:render` | 4 passed with single-process Chrome flags |
| Isolated renderer timeout test | Passed |
| `git diff --check` | Passed |

The default browser launch failed with macOS Mach port permission errors, including on the isolated retry. I reran the unchanged render suite using a temporary browser launcher that supplies single-process flags. All four tests passed.

### Manual demos

`pnpm studio review-demo` printed:

```text
Planted 90% instead of 50% — BLOCKED — sent back to writer (approved) — facts: L2: https://kestrel.example/release does not support 90%. Source figures: 50%, 200, 100, 40, 4000, 8000, 80, 8000.
Restored 50% — PASS (reviewed) — Clear explanation of the hosted rate cut.
```

Ran twice:

```sh
pnpm studio produce --brand demo --topic "How coding assistants help small teams review changes"
```

First run printed:

```text
Video 5ced16af-a5cf-4888-8b13-0f135269539b
Script written
Scenes planned
Voice and captions ready
Rendered 9:16 and 16:9
Frame check passed
```

The second run returned the same video ID and both existing MP4 paths without repeating production. Both file checksums matched, and the scene cache was empty afterward.

### Remaining outside scope

The following pinned failures remain intact because their implementations are outside the assigned files.

- Direct scheduling and release bypasses require changes in `packages/db/src/video-state.ts`.
- In-place edits **after** review require database immutability or publisher-side integrity verification. Edits during review are now detected.
- Duplicate editor billing belongs to research activities.
- Publishing authorization and cross-brand media ownership belong to publishing and database enforcement.

I did not run live publishing, paid agents, Temporal or the Docker-backed stack. All demos used dry-run mode with offline agents and real rendered MP4s.

Changes remain uncommitted in the working tree.