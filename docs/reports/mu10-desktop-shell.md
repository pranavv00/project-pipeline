Continued the existing work and left all changes uncommitted.

**The desktop shell builds successfully on macOS arm64.** The unsigned ZIP is 437.7 MiB. All seven desktop tests passed, including crash recovery and publishing workflow persistence.

### Changes

| Files | Implementation |
|---|---|
| `apps/dashboard/next.config.mjs` | Standalone Next.js output and workspace tracing root. |
| `apps/desktop/shell/main.mjs`, `lifecycle.mjs`, `preload.cjs` | Single-instance handling, keychain protection, environment isolation, first-run doctor, sidecars and restart backoff. |
| `shell/core.cjs`, `src/runtime.mjs`, `src/register.mjs` | Shared dashboard, Temporal worker, PGlite owner and loopback socket. |
| `shell/cli.mjs` | CLI access with the app running or stopped. |
| `shell/stage.mjs`, `assets.mjs`, `build.mjs` | Dependency staging, checksummed binaries, signing configuration and GitHub updates. |
| `test/`, `README.md` | Tests, build instructions, size breakdown and source citations. |

No database schema changes. Publishing remains in `dry_run`.

### Verification

| Command | Result |
|---|---|
| `pnpm typecheck` | Passed |
| `pnpm exec tsc --noEmit -p apps/desktop` | Passed |
| `pnpm exec vitest run apps/desktop/test/shell.test.ts` | 5 passed |
| `pnpm -C apps/desktop/shell test:temporal` | 2 passed |
| `pnpm -C apps/desktop/shell studio inbox` | `Inbox empty` |
| `npm --prefix apps/desktop/shell run package` | Unsigned ZIP built |
| `pnpm check` | **13 timed out, 2,450 passed, 3 expected failures** |

The full check ran once. Lint and typechecking passed. All 13 timeouts occurred in existing CLI, media and workflow tests outside the assigned files.

### Installer sizes

| Target | Size |
|---|---:|
| macOS arm64 | 437.7 MiB measured |
| macOS x64 | ~462 MiB estimated |
| Windows x64 | ~519 MiB estimated |
| Linux x64 | ~486 MiB estimated |

The [desktop README](apps/desktop/README.md) includes the component breakdown and reproduction commands.

### Remaining limitations

- The packaged backend returned `401` without the cookie and `200` with it. Native Electron window testing was blocked by an AppKit registration abort in the sandbox.
- Signing, notarization, updates and the other three native builds remain unverified.
- The separate provider and workspace-key implementations are absent from this checkout. The shell includes integration points and fallback Claude/Codex diagnostics, but full provider routing and KEK consumption remain outstanding.
- Desktop CLI access uses `pnpm -C apps/desktop/shell studio`. The root CLI script was outside scope.

The build is suitable for further integration and local testing. It is not yet verified for creator distribution.