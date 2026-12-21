Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Other workers may be running. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: when a stage of Studio fails because something outside it is down, the operator is told only that it failed. Make every stop say what failed underneath and what to do about it.

## What happened

On 2026-12-21 the lead ran `DATABASE_URL= pnpm studio run-day --brand demo --approve-held` in a checkout whose `.env` sets `S3_ENDPOINT=http://localhost:9000`, with the container stack not running. Overriding `DATABASE_URL` switched the database to the embedded one, and the object store stayed on a MinIO that was down. Every video stopped in seven seconds with:

```text
needs_human / stage_failed — production — stage_failed — Voicing the script failed after retries.
```

Nothing more. `pnpm studio produce --video <id> --verbose` printed "No failed agent runs recorded" and the same line. No alert was written. The cause (the object store refused the connection) appeared nowhere. A fourth video stopped with "Unable to build a valid package." for the same underlying reason.

## Yours

`packages/workflows/src/production/`, `review/`, `pipeline/` and `publishing/` (how a failed activity becomes a hold and its detail), `packages/workflows/src/local.ts` (the retry wrapper), `packages/storage/`, `packages/workflows/src/runtime.ts` (start-up checks), `apps/cli/src/commands/` (how a stop is printed), and their tests. Do not change what any stage does when it succeeds.

## Do

1. **The cause survives.** When an activity keeps throwing and the stage gives up, the hold's detail carries the underlying error's message, redacted, after the stage's sentence. Find every place the message is dropped (the line above ends in a space where the cause should be) and fix the cause of that, not each call site by hand. An error with an empty message reports its class and, where it has one, its code (`ECONNREFUSED`).
2. **Unreachable services are named.** A refused or timed-out connection to the object store, the database or Temporal is reported as that: which service, which address, and the one or two things the operator can do (start the stack with `pnpm stack:up`, or unset the setting to use the local folder or the embedded database). Check the current AWS SDK docs for how its errors expose the cause.
3. **Fail at the door, not in the middle.** A command that will write objects checks at start that the object store answers, and refuses to start with the message from 2 if it does not. The same for the database. A run must not approve four held ideas and then fail each one on the first write.
4. **A mixed setup is said out loud.** When the database is the embedded one and the object store is remote, or the reverse, print one line at start saying so. It is allowed; it is usually a mistake.
5. **`--verbose` shows the stack** of the underlying error for a stopped video, redacted.
6. **An alert is written** for a day that stops on an unreachable service, once, not once per video.

## Tests

On behaviour: an object store that refuses connections makes `run-day` refuse to start with a message naming the store, its address and what to do, and changes no video; an object store that fails after the start produces a hold whose detail names the store and the error; an error with an empty message still yields its class and code; a token-shaped string in an underlying error is redacted in the detail, the alert and the verbose output; the mixed setup prints its line.

## Finishing

Reproduce the original failure first (point `S3_ENDPOINT` at a closed port) and paste what the command prints before and after your change.
