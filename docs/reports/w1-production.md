**M2 production is implemented.** The offline demo produced both MP4s, passed frame checks, and successfully replayed the same video. All changes remain uncommitted.

### Verified outputs

| Output | Resolution | Duration | Size | Loudness |
|---|---|---|---|---|
| [9:16 MP4](.studio/objects/videos/bcdd816f-95d5-4465-adbf-f64824490fa0/production/0/9x16/video.mp4) | 1080 × 1920 | 44.68 s | 2.53 MB | −14 LUFS |
| [16:9 MP4](.studio/objects/videos/bcdd816f-95d5-4465-adbf-f64824490fa0/production/0/16x9/video.mp4) | 1920 × 1080 | 44.68 s | 2.41 MB | −14 LUFS |

Both have H.264 video, AAC audio, 30 fps and burned-in captions. The offline voice provider generates timed synthetic tones, so the demo has sound but no intelligible narration.

### Files changed

**`packages/render/src/driver/`**

| File | Implementation |
|---|---|
| `index.ts` | Bundles once, renders requested aspects, joins scenes, mixes and normalizes audio, muxes, preflights and stores outputs. |
| `checkpoint.ts` | Content-keyed scene checkpoints, atomic file completion and render deadlines. |
| `renderer.ts` | Injectable renderer and supervised worker process with forced termination. |
| `worker.ts` | Remotion browser reuse, scene frame ranges, stills, offline browser discovery and free-license configuration. |
| `checkpoint.test.ts` | Crash recovery, changed-input invalidation and hung-render termination. |

**`packages/workflows/src/production/`**

| File | Implementation |
|---|---|
| `types.ts` | JSON activity, attempt, hold and production-result contracts. |
| `orchestration.ts` | Deterministic production sequence, two visual repair attempts and operator escalation. |
| `activities.ts` | Agent execution, voice, captions, rendering, frame checks, snapshots, progress and idempotent persistence. |
| `local.ts` | Approved-video selection, operator topics, topic locking, retries and concurrent in-process request deduplication. |
| `activities.test.ts` | Replay, artifact and event idempotency, holds, selection and repeated render failures. |
| `orchestration.test.ts` | Happy path, repair limits, budget failures, schema failures and exhausted retries. |

**Integration files**

- `packages/render/test/production.render.ts` — real end-to-end rendering, media inspection and encoded caption checks.
- `packages/workflows/src/index.ts` — appended production exports.
- `apps/cli/src/commands/produce.ts` — CLI command, stage reporting and output paths.
- `apps/cli/src/commands/index.ts` — appended command registration.
- `packages/db/migrations/0009_production.sql` — supplies an idempotency key for operator-created video events before insertion into the append-only history.

### Contracts and schema

Added `Renderer`, `Job`, `RenderRequest`, `Delivery`, `ProductionActivities`, `ProductionInput`, `ProductionResult` and related production types.

Scene-plan artifact metadata stores `styleId`, `spec` and `tokens`. Render metadata stores still references by scene. Render and frame-check artifacts use aspect variants and revision-specific idempotency keys.

The migration adds one trigger and trigger function. Existing tables, core schemas, state transitions and package dependencies are unchanged.

### Run it

```bash
pnpm studio produce --brand demo --topic "Testing a new coding assistant"
```

Expected output, with a generated video ID and absolute file paths:

```text
Video <id>
Script written
Scenes planned
Voice and captions ready
Rendered 9:16 and 16:9
Frame check passed
9:16 .../production/0/9x16/video.mp4
16:9 .../production/0/16x9/video.mp4
```

To select the next approved video or resume a named video:

```bash
pnpm studio produce --brand demo
pnpm studio produce --brand demo --video <id>
```

Offline rendering requires FFmpeg, ffprobe and a locally installed Chrome or cached Remotion headless shell.

### Test results

| Command | Result |
|---|---|
| `pnpm check` with offline mode | **Passed** — lint, typecheck, 711 tests across 46 files |
| `pnpm test:render packages/render/test/production.render.ts` | **Passed** — fresh-cache real production render in 110 seconds |
| CLI topic creation and named-video replay | **Passed** |
| `git diff --check` | **Passed** |
| Full `pnpm test:render` | **Partial** — production passed, existing render suite failed during browser startup |

The existing `render.render.ts` suite encountered a macOS Mach-port permission denial launching Chrome. The production driver handles this environment with single-process headless Chrome settings. I left the existing suite untouched because it is outside the assigned files.

Live agents, paid narration, real Postgres, S3 and Temporal-server execution remain unverified. The production orchestration is ready for Temporal binding, but worker registration is outside this worktree’s assigned scope.