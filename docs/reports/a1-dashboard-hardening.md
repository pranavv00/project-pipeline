Implemented all five fixes in the working tree. Publishing remains in `dry_run`.

### Changes

- **`access.ts`, `proxy.ts`, `actions.ts`, `runtime.ts`** — Host allowlist, strict Origin checks, constant-time sign-in, throttling, eight-hour HttpOnly/Strict sessions and sign-out.
- **`oauth.ts` and callback route** — Provider navigation opens a same-origin form that submits with the Strict operator cookie. Existing one-use OAuth state validation remains intact. Settings parsing is unchanged.
- **Styles preview** — Samples now show settled scene content.
- **`covers.ts` and media route** — FFmpeg generates display-sized JPEGs with server and browser caching. No new dependency.
- **`tsconfig.check.json`** — Typecheck ignores stale Next-generated route files.
- **`.env.example`, README and tests** — Documented both dashboard settings, removed the duplicate seed and switched to `demo-world`.

No database schema changes.

### Image measurements

Measured in Chrome at 1440 × 900 against the fully rendered six-brand demo.

| Today | Before | After | Reduction |
|---|---:|---:|---:|
| Initial screen | 56,133 B | 16,449 B | 70.7% |
| Rest of today expanded | 390,555 B | 55,312 B | 85.8% |

The new demo already has smaller original covers. Separately, a 1.25 MB portrait frame resized to 15.7 KB for the hero.

Captured and inspected fresh [Today](apps/dashboard/docs/screens/today.png) and [Styles](apps/dashboard/docs/screens/styles.png) screenshots, including phone variants.

### Verification

- `pnpm studio demo-world` — six simulated brands, 396 decisions, 72 lessons.
- Production build and smoke tests passed.
- All six JavaScript budgets passed. Today measured 147.1/170 KB and Styles 148.2/158 KB.
- Final dashboard lint, typecheck and 32 focused tests passed.
- Browser sign-in, authenticated action, OAuth return and sign-out passed.

**Full check caveat:** The single requested `pnpm check` had 1 failure, 1,678 passes and 3 expected failures. I corrected the runtime interaction that caused the workflow test failure and verified the equivalent regression locally. I did not rerun the full suite or the out-of-scope workflow test, respecting your test restrictions.

**Port 3210 was already occupied.** I left its process untouched and stopped my temporary verification servers. No live OAuth provider or publishing endpoint was contacted.