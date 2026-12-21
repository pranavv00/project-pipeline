Implemented all four fixes. **`pnpm check` passed** with 909 tests passed, 3 expected failures, and all 79 test files green.

### Changes

| Files | What changed |
|---|---|
| `packages/db/src/client.ts` | Exclusive embedded database lock with process identification, recovery instructions and stale-lock takeover. |
| `packages/workflows/src/learning/brain.ts`, `.gitignore` | Dry-run notes and reports now live under `.studio/brain/<slug>/dry_run/`. Live notes remain in `brain/`. |
| `packages/db/src/brand-admin.ts`, `seed.ts` | Validated brand creation, style attachment, starter notes, profile editing and pause/resume. Seeding preserves operator edits. |
| `apps/cli/src/commands/brand.ts`, `alerts.ts`, `index.ts` | Added and registered both CLI commands. |
| `packages/workflows/src/alerts/`, `temporal/main.ts` | Telegram and fake sinks, redaction, persistent delivery claims and worker polling every minute. |
| `packages/db/migrations/0016_ops.sql` | Added `delivery_claimed_at` and `delivered_at` to alerts, independently of acknowledgement. |
| `.env.example` | Documented runtime settings, removed unused Pexels configuration and added drift detection. |

Updated package exports and added behavioral tests for each fix.

### CLI verification

Ran these against a fresh embedded database.

```text
$ pnpm studio brand add .studio/brand.json
ops-check added on approve_all

$ pnpm studio brand list
demo  Tech in 24  en  approve_all  active
ops-check  Daily Science  en  approve_all  active

$ pnpm studio brand set ops-check --pause --profile .studio/profile.json
ops-check paused

$ pnpm studio brand set ops-check --resume
ops-check resumed

$ pnpm studio alerts --send
No open alerts.
Telegram is not configured. Nothing sent.

$ pnpm studio report --brand demo --week 2026-W51
# Tech in 24 · 2026-W51 · DRY RUN
```

`brand show ops-check` confirmed the edited tone, attached style and unchanged `approve_all` mode.

The add file accepts JSON containing `slug`, `name`, `language`, `styles` (style slugs) and `profile`. The `--profile` option takes a replacement `BrandProfile` JSON file.

### Verification and limitations

- All 23 tests across the six touched test files passed before the single full check.
- Verified stale-lock recovery using a child process that exited without closing its database.
- Verified simulated pipeline learning and reports leave Git status unchanged.
- Checked the [official Telegram Bot API](https://core.telegram.org/bots/api#sendmessage) and tested requests with mocked HTTP. No real Telegram message was sent.
- Unconfirmed Telegram requests remain claimed to prevent duplicate sends. A timeout may therefore require manual inspection.
- Did not run live Postgres, Temporal, dashboard or browser-render integration tests.

Changes are uncommitted and ready for the lead.