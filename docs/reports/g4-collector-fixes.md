Both findings in [thermo-collectors.md](file:///Users/apple/Developer/Next%20Startup/piepline/docs/audits/thermo-collectors.md) are **confirmed**:

1. **Shared breaker (finding 1) — confirmed.**
   - [breaker.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/g3-collectors/packages/agents/src/scout/breaker.ts#L15-L17) keyed `loadBreaker`/`saveBreaker` by `source.kind` alone.
   - Collector sources in [collectors/index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/g3-collectors/packages/agents/src/scout/collectors/index.ts#L189-L195) use `kind: "x"`, `"linkedin"`, and `"instagram"` with `tier: "collector"`, colliding with the official sources (`feeds.ts:49` `kind: "x"`, `sources/index.ts:110` `syndicated(http, "linkedin")`, `instagram.ts:14,75` `kind: "instagram"`).
   - `scout_breakers.source` and `scout_reads.source` are plain `text NOT NULL` columns ([0002_scout.sql](file:///Users/apple/Developer/Next%20Startup/piepline-wt/g3-collectors/packages/db/migrations/0002_scout.sql#L9-L23)), so `collector:<kind>` works with no schema change and existing official rows keep working unchanged.
   - While tracing the fix, two related bugs appeared when both `breaker.ts` and `collectors/index.ts` share `collector:<kind>`: item validation in `breaker.ts` needed to keep checking `source.kind` (not the prefixed key), and `collectors/index.ts` needed to skip its own breaker read/write during `pollSource` (otherwise failures double-counted and half-open trials rejected their own reservation).

2. **Detached child and leftover job directories on interrupt (finding 2) — confirmed.**
   - [process.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/g3-collectors/packages/agents/src/scout/collectors/process.ts) spawned workers with `detached: true`.
   - Grepping `packages/` and `apps/` showed no `SIGINT`/`SIGTERM` handler outside `packages/workflows/src/temporal/main.ts`, and no startup sweep of `job-*` or `studio-watch-*` directories.

## Changes

- [breaker.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/g3-collectors/packages/agents/src/scout/breaker.ts): added `breakerKey(source)` (`"collector:" + source.kind` for `tier === "collector"`, else `source.kind`) and `breakerHeld` (`AsyncLocalStorage<string>`); used `key` for `loadBreaker`/`saveBreaker` and failure logging, wrapped `source.poll()` in `breakerHeld.run(key, ...)`, and kept `source.kind` for item validation and `recordItemsRead`.
- [collectors/index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/g3-collectors/packages/agents/src/scout/collectors/index.ts): called `cleanupStale(stateDir)` at the start of `run()` (after the `reason()` gate), and skipped duplicate breaker load/save in `run()` when `breakerHeld.getStore() === key` (still calling `record()` and still managing the breaker directly for smoke tests / direct calls).
- [process.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/g3-collectors/packages/agents/src/scout/collectors/process.ts):
  - Added `createJobDir(parent, prefix)` (writes `owner.pid` with mode `0o600` in the `0o700` temp directory).
  - Added `cleanupStale(dir = base)` to remove `studio-watch-*` under `dir` and `job-*` under each known kind (`instagram`, `x`, `linkedin`, `video`, `scenes`) when `owner.pid` names a dead PID (`ESRCH`), or when `owner.pid` is missing/unreadable and `mtime` is older than 60s; leaves live PIDs (`0`/`EPERM`), recent ownerless directories, and symlinks alone.
  - Added `trackJob(job)` with lazy `SIGINT`/`SIGTERM` handlers installed only while `activeJobs.size > 0`: detaches listeners, sends `SIGKILL` to every tracked child process group first, removes every tracked job/watch directory with `rmSync`, and re-raises the signal on itself if no other listener is attached.
  - Updated `worker(job, destination, runtime?)` to sweep stale dirs, create `cwd` via `createJobDir`, register `active` (setting `pid` synchronously on `spawn`, clearing on `error`/`close`, untracking after `rm` in `finally`), and accept optional `runtime` (`baseDir`, `command`, `args`) so tests can drive `worker()` with a fake child in an isolated temp directory.
- [watch/index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/g3-collectors/packages/agents/src/watch/index.ts): job-directory handling only — when `options.publicClip` is true, sweeps stale dirs under `base`, creates `studio-watch-*` via `createJobDir`, tracks it via `trackJob({ cwd: dir })`, and untracks after `rm` in `finally`.
- [collectors.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/g3-collectors/packages/agents/test/collectors.test.ts): added tests for:
  - collector challenge opening `collector:x` for 24h while official `x` stays closed and polled;
  - three ordinary collector failures opening `collector:linkedin` on the 3rd (not 2nd), leaving official `linkedin` closed and polled;
  - half-open recovery on a real collector source without rejecting its own reservation;
  - single real collector failure not double-counting, and daily-budget `Limited` leaving official `linkedin` closed;
  - official failure still opening the official breaker, and an existing official `x` breaker row still honoured without blocking the collector;
  - `cleanupStale` and `worker()` removing dead-PID and aged legacy `job-*` / `studio-watch-*` directories while leaving live-PID dirs, recent ownerless dirs, and symlinks untouched;
  - `SIGTERM` and `SIGINT` killing both a detached sleeping fake child and its grandchild and removing the job directory before exiting (driven via `node --import tsx`).

## Tests & `pnpm check`

Touched test file:
```
pnpm exec vitest run packages/agents/test/collectors.test.ts
 Test Files  1 passed (1)
      Tests  12 passed (12)
   Start at  06:19:41
   Duration  1.10s (tests 91%, import 6%, transform 3%)
```

Full check (after fixing `SourceKind` type casts in `test/collectors.test.ts`; the first `pnpm check` failed only on those 12 casts):
```
pnpm check
== lint
$ eslint .
== typecheck
$ pnpm -r --no-bail typecheck
... (all packages and apps passed)
== test
$ vitest run
 Test Files  91 passed (91)
      Tests  951 passed | 8 expected fail (959)
   Start at  06:20:35
   Duration  25.39s (tests 92%, import 7%, transform 1%)
== ci passed
```

## Not checked

- Did not run any real collector, Python worker, Playwright/Chromium, or network request.
- Did not commit or inspect git diff (git is unavailable in the sandbox).
- Did not test `watchVideo(..., { publicClip: true })` end-to-end with a signal interrupt; only `worker()` was driven directly with a fake sleeping child and grandchild (both share `createJobDir`/`trackJob`/`cleanupStale`).
