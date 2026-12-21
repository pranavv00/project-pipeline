Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Other workers are running. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: a code-quality review of Studio found that the rules on its publish path have no single owner: the publisher is assembled outside its own package, when a held post may resume is decided in five places that have drifted, and settings are parsed twice. Give each rule one home, without changing what the system does.

## Read as well

`docs/audits/thermo-code-quality.md`, findings 1, 2, 4 and 5, and `docs/audits/thermo-bugs-security.md`, finding 7. They give file and line. The send path changed today (PRs #51 and #52), so some line numbers have moved: find the code, do not trust the numbers. Confirm each finding yourself; if one is no longer true, say so.

## Yours

`packages/publisher/`, `packages/workflows/src/publishing/`, `packages/workflows/src/temporal/publishing-*.ts`, `packages/workflows/src/research/graph.ts`, `packages/db/src/publications.ts` and `candidates.ts`, the two call sites that compute a topic lock key (`packages/workflows/src/research/activities.ts` and `packages/workflows/src/production/local.ts`), a new migration `packages/db/migrations/0021_hold_reasons.sql`, one line in `apps/dashboard/src/oauth.ts` (see 3), and their tests.

Not yours: the rest of `apps/dashboard` and `packages/db/src/dashboard.ts` (another worker is hardening the dashboard now), `apps/cli`, `packages/agents`, `packages/workflows/src/demo`, `production` beyond that one call site, and `review`. Where a string you are replacing is also matched in a file that is not yours, leave that file, and list it in your report.

## Do

1. **The publisher is built in one place (quality 2, bug review 7).** `packages/workflows/src/publishing/publisher.ts` imports the publisher's internals by relative path and builds its own live adapters; `packages/workflows/src/research/graph.ts` builds a third vault to read Instagram discovery. Make `createPublisher` the only place a vault or a live adapter is built: it returns the per-publication publish the worker and CLI use today, and the publisher package exports a reader for discovery, so research never holds a decrypted token. `PUBLISH_MODE` comes from the parsed config, with one remaining assertion inside the live adapter. `previousKeys` (key rotation) is set by no caller and never reaches the adapters that upload: wire it end to end with a test, or delete it; say which and why. After this, checking "only the publisher decrypts tokens" means reading one package.
2. **One typed reason a publication is held, and one rule for when it resumes (quality 1).** The reason is stored as free text, a closed type for it exists but the database layer does not use it, and control flow matches on sentences such as `"quota or rate limit"`. Store a typed reason with a `CHECK` constraint (migrate existing rows), export one `resumable()` predicate with the timing windows as shared constants, and have the dispatcher's SQL only select candidates that TypeScript then filters through that predicate. The review found the copies already disagree on whether an account or authorization hold checks the project; decide the right rule, apply it once, and say what you decided.
3. **Settings parsed once (quality 5).** OAuth client settings and the `VAULT_KEY` check are parsed in both the dashboard and the workflows package. The publisher exports one function for each, and both callers use it. In `apps/dashboard/src/oauth.ts` change only the lines that parse those settings.
4. **One topic lock key (quality 4).** The key that stops two brands covering the same story is computed by two copies of the same function. `tryLockTopic` derives the key from the topic itself, and both copies go.

## What must not change

Behaviour. The suite is the net: every existing test passes unchanged unless it asserted one of the duplicated strings, in which case it now asserts the typed value. `pnpm studio simulate --days 14` and `--days 14 --faults` still print zero missed and zero doubled. Run both and paste the output. `pnpm test:temporal` still passes; run it.

## Tests

A test that fails if any file outside `packages/publisher` imports from its `src/` by relative path or constructs a vault. A test of `resumable()` as a table over every hold reason and timing case. The migration test: existing free-text reasons map to typed ones and an unknown one is refused.
