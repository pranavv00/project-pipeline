## M3 complete — packaging and review gate

Resumed the existing uncommitted implementation, finished it, and verified the offline milestone. **All 723 tests pass across 46 test files.** Changes remain uncommitted for the lead.

### What changed

| File | Implementation |
|---|---|
| `packages/core/src/package.ts` | Package schema, ten scored titles, winning-title selection, thumbnail constraints and render-version references. |
| `packages/core/src/review.ts` | Added the structured reviewer answer contract. Preserved existing routing rules. |
| `packages/agents/src/roles/package-video.ts` | Packager agent with title, copy, numeric and clickbait validation. |
| `packages/agents/src/roles/review-video.ts` | Independent, tool-free reviewer restricted to finished frames, captions, public package and cited sources. |
| `packages/agents/src/roles/*.test.ts` | Package validation, reviewer isolation and score validation tests for both new roles. |
| `packages/agents/fixtures/agents/{packager,reviewer}/` | Offline agent recordings, including the existing Kestrel writer example. |
| `packages/render/src/remotion/thumbnail/index.tsx` | Three brand-token-driven thumbnail treatments. |
| `packages/render/src/thumbnails.ts` | Remotion Node API for rendering three PNG stills. |
| `packages/workflows/src/review/types.ts` | JSON activity and orchestration contracts. |
| `packages/workflows/src/review/orchestration.ts` | Deterministic package, assess and route sequence. |
| `packages/workflows/src/review/activities.ts` | Transactional artifact storage, review persistence, autonomy gates, retries, flagging and stale-assessment protection. |
| `packages/workflows/src/review/checks.ts` | Injected source reader, recorded evidence, claim and wording checks, quality and scene-order comparisons. |
| `packages/workflows/src/review/inputs.ts` | Production artifact validation and last-ten-video history lookup. |
| `packages/workflows/src/review/media.ts` | FFmpeg frame sampling, loudness measurement and platform preflight checks. |
| `packages/workflows/src/review/demo.ts` and `recordings/` | Isolated offline demonstration with correct and deliberately incorrect captioned MP4s. |
| `packages/workflows/src/review/review.test.ts` | 22 workflow tests covering routing, holds, independence, retries, replacement and media failures. |
| `apps/cli/src/commands/review.ts` | Both review commands. |
| `packages/db/migrations/0010_review.sql` | Durable assessment checkpoint for idempotent retries and unavailable reviewers. |

Appended registrations only to the three shared indexes for agents, workflows and CLI commands.

### Contracts and schema

- Added `PackageDraft`, `VideoPackage`, `ThumbnailText`, `ReviewerInput`, `ReviewAnswer`, `ReviewActivities`, `ReviewInput`, `ReviewResult`, `Packaged`, `Assessment` and `SourceReader`.
- Added `review_assessments`, keyed by video event and referencing the package artifact.
- Preserved the existing state machine, review table, publisher delivery contract and state writer.
- Unavailable reviews leave a checkpoint without creating an approvable scored review. A second opinion cannot reuse an earlier pass after an outage.

### Run it

```bash
pnpm studio review-demo
```

Verified output, abbreviated:

```text
Planted 90% instead of 50% — BLOCKED — sent back to writer (approved)
facts: L2: https://kestrel.example/release does not support 90%.

Restored 50% — PASS (reviewed)
Clear explanation of the hosted rate cut.
```

```bash
pnpm studio review --video <id>
```

Packages and reviews a rendered video, or resumes an existing package. A separate CLI smoke test against the default `approve_all` brand produced:

```text
HELD — awaiting_approval (needs_human) — Clear explanation of the hosted rate cut.
```

### Verification

| Check | Result |
|---|---|
| `pnpm check` with offline package-manager settings | **Passed** |
| ESLint and workspace typechecks | Passed |
| Repository tests | **723 passed, 46 files** |
| Review workflow tests | **22 passed** |
| Offline wrong-claim demonstration | Passed |
| Real FFmpeg checks against damaged media | Passed |
| `git diff --check` | Passed |

### Remaining limitations

- The Remotion bundle built successfully. Actual still rendering remains unverified because macOS denied browser startup for both installed Chrome and headless Chromium. The offline demo uses recorded PNG covers.
- Source verification defaults to recorded pages. A live source reader must be injected for other sources. Missing evidence holds the video.
- Deterministic claim matching is lexical and numeric. Semantic judgment remains with the independent reviewer.
- Live Claude calls, real Postgres and Temporal-server execution were not exercised.
- `PROGRESS.md` and shared Temporal worker registration remain untouched under the worktree ownership rules.

No commit was created.