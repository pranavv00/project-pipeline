Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

The machine is heavily loaded by other workers rendering video. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: Studio's owner's manual (`README.md`, "Known problems") lists faults an operator hits on day one. You are fixing four of them: numbers 4, 6, 8 and 9. Read that section and `docs/guide/troubleshooting.md` for the exact symptoms before you start.

## Yours

`packages/db/src/client.ts` and `seed.ts`, a new `packages/db/src/brand-admin.ts`, `packages/db/migrations/0016_ops.sql` if needed, a new `apps/cli/src/commands/brand.ts`, a new `packages/workflows/src/alerts/`, the dry-run output paths in `packages/workflows/src/learning/`, `.env.example`, `.gitignore`, and tests for each.

Not yours: `apps/dashboard` (a designer is rebuilding it), `packages/render`, `packages/agents`. Other workers have unmerged changes in `packages/db/src/seed.ts` (more demo brands) and under `packages/workflows/src/learning/`, so keep your edits there small and local.

## Fix

1. **Two processes on one embedded database (problem 4).** Today the CLI and the dashboard can both open `.studio/pglite`; each works on its own copy and writes are lost with no error. Make the second opener fail at once with a message that names the process holding the database and says what to do (stop it, or point both at Postgres with `DATABASE_URL`). A lock left by a process that has died is taken over. In-memory test databases are unaffected.
2. **Dry runs dirty the git tree (problem 6).** `report`, `run-day` and the learning stage write dry-run notes and reports under `brain/<brand>/dry_run/`, which is tracked. Nothing a dry run writes may land in a tracked folder: move those outputs under `.studio/` and keep `brain/` for what a live run learned. A test runs the dry-run paths and fails if `git status` would show anything new.
3. **No way to add a brand (problem 8).** Add `pnpm studio brand list | show <slug> | add <file> | set <slug> ...`. `add` takes a profile file, validates it with `BrandProfile`, attaches the styles named, and creates the brand's notes folder under `brain/<slug>/` with the starter notes the agents expect. A new brand always starts on `approve_all` and cannot be created on any other mode. `set` pauses or resumes a brand and edits its profile; changing autonomy stays with the existing `autonomy` command. Then fix the seed: it must create the demo brand when missing and never overwrite a profile the operator has edited.
4. **`.env.example` out of step, and alerts go nowhere (problem 9).** Make `.env.example` list exactly the variables the code reads, each with one line saying what it is for, and add a test that fails when the two drift apart. Then deliver alerts: today they are rows only. Add an alert sink interface with a Telegram implementation over the official Bot API (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`; check the current docs) and a fake. Each alert is sent once, however often the delivery runs; its text goes through `redact`; with no token set nothing is sent and nothing fails. Delivery runs from the worker and from a `pnpm studio alerts [--send]` command that also lists open alerts.

## Tests

One per fix, on behaviour: the second opener refused and a dead lock taken over; a dry run leaving the tracked tree clean; a brand added from a file appearing in `brand list`, starting on `approve_all`, and a bad profile refused with the reason; the seed leaving an edited profile alone; the env test; an alert delivered once across two runs with a token-shaped string redacted.
