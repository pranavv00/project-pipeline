Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Goal: Studio's research collectors (code that runs outside programs to read public pages and short videos) were reviewed for safety before merging. The review found every hard rule held, and two defects to fix first. Fix those two, and nothing else.

You are in the worktree of the collectors branch. Git does not work in your sandbox; do not try to commit. Make no network request to any platform and do not run a collector: test against recorded outputs and fakes.

The review, with file and line for each finding, is `/Users/apple/Developer/Next Startup/piepline/docs/audits/thermo-collectors.md`. Read it first, then confirm each finding in the code yourself. If one is wrong, say so with the evidence instead of changing code to satisfy it.

## Yours

`packages/agents/src/scout/breaker.ts`, `packages/agents/src/scout/collectors/`, `packages/agents/src/watch/index.ts` (the job-directory handling only), and their tests under `packages/agents/test/`. Nothing else.

## Fix

1. **A collector and the official source of the same kind must not share a breaker (finding 1).** The circuit breaker is keyed by `source.kind` alone. The X and LinkedIn collectors use the same kinds as the official X and LinkedIn sources. So when a collector is challenged or blocked, or fails three times, or a smoke test uses up the day's budget, the official source for that brand is skipped too, for up to 24 hours. Key the breaker so a collector source has its own (the collector runner already keeps a `collector:<kind>` key for its own records; one key per collector is what the brief asked for). An existing database has breaker rows under the old keys for official sources: those must keep working unchanged.
2. **An interrupted run leaves nothing behind (finding 2).** The collector child is started detached, so Ctrl-C on the CLI never reaches it, the `finally` blocks that clean up never run, and the child keeps going with no wall-clock limit. Left behind under `.studio/collectors/`: the downloaded clip, and for X a session database holding the research account's tokens. Do both of these: on SIGINT and SIGTERM, kill every running collector child's process group and remove its job directory before the process exits; and at the start of every collector run, remove job and watch directories left by an earlier run that died, without touching a directory a live run of another process is using.

## Tests

On behaviour, with fakes: a collector challenge leaves the official source's breaker closed and the official source still polled; three collector failures do the same; an official source's failure still opens the official breaker as before; an existing breaker row for an official source is still honoured; a stale job directory from a dead run is removed at the next run and a live one is left alone; a termination signal kills the child group and removes the job directory (drive it with a fake child that sleeps).

## Finishing

Run only the test files you touch while you iterate, then `pnpm check` once at the end; it must pass. Your final message: for each finding, confirmed or not and why; what you changed, file by file; the tests and what they printed; the `pnpm check` result; anything you did not check.
