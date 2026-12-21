Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: Studio is offered to creators as a desktop app, the way T3 Code packages a local server that drives local agent CLIs. A creator installs one signed app, opens it, and Studio runs on their machine with their own signed-in CLIs, their files and database in the app's data folder, and their secrets in the system keychain, with nothing to install by hand.

## Read

`docs/design/multi-user.md` (decisions 3, 5 and 9), `apps/dashboard/next.config.*` and `src/runtime.ts`, `packages/workflows/src/temporal/main.ts`, `packages/db/src/client.ts` (the embedded lock), `docs/guide/data.md`. Electron: https://www.electronjs.org/docs/latest/api/utility-process, https://www.electronjs.org/docs/latest/api/safe-storage, https://www.electronjs.org/docs/latest/tutorial/updates, https://www.electronjs.org/docs/latest/tutorial/code-signing, the electron-builder and electron-updater docs. https://github.com/sindresorhus/shell-env. https://nextjs.org/docs/app/api-reference/config/next-config-js/output. https://docs.temporal.io/cli/server. https://pglite.dev/docs/pglite-socket. T3 Code's `apps/desktop` (https://github.com/pingdotgg/t3code) for how it starts its server. Cite each.

## Yours

A new `apps/desktop/` (Electron main, preload, core-process entry, sidecar management, builder config, update config), the `output: 'standalone'` and `outputFileTracingRoot` lines in `apps/dashboard/next.config.*`, and their tests. Not yours: anything else in `apps/dashboard`, any package.

## Build

1. **Main process**: single-instance lock; read the login shell's environment once with `shell-env` and keep `PATH` and the variables each CLI descriptor names (from `pv1`), nothing else; unlock or create the two KEKs in `safeStorage`, and refuse to store secrets when the backend is `basic_text`; pick free loopback ports.
2. **Sidecars**: start the bundled Temporal CLI with `server start-dev --ip 127.0.0.1 --db-filename <userData>/temporal.db`; fork the core process with `utilityProcess`, running the Next.js standalone server (`HOSTNAME=127.0.0.1`) and the Temporal worker in that one process so it alone holds PGlite; set `STUDIO_EMBEDDED_DIR`, `STUDIO_OBJECT_DIR`, the KEK bytes through the message port (never env or argv), and a per-launch `STUDIO_SHELL_TOKEN` that becomes a cookie on the window. Wait for a health check, then open the window.
3. **CLI access while the app runs**: expose the database through `pglite-socket` on loopback so `pnpm studio` works against the running app; without the app, the CLI opens PGlite directly as today.
4. **First run**: run the providers `doctor` and show which CLIs are installed and signed in, and which keys are set.
5. **Quit and crash**: drain the worker, stop the core, stop Temporal; restart a crashed core with backoff; a stale lock from a crash is reclaimed as today.
6. **Packaging**: electron-builder for macOS (arm64, x64; hardened runtime; notarisation through `notarytool` with an App Store Connect API key from env), Windows (x64; signing command for Azure Artifact Signing or a certificate, from env), Linux AppImage. Bundle chrome-headless-shell for Remotion, FFmpeg and the Temporal CLI per platform. electron-updater from GitHub Releases. No credentials in the repo; a build without them produces an unsigned local build and says so.

## Tests

- Isolation of the machine's secrets: the environment the core process and each CLI child receive contains no KEK, no `VAULT_KEY`, no token (dump it from a fake CLI).
- The dashboard refuses a request without the shell token from a non-loopback host, as today.
- Temporal state survives an app restart: a publishing workflow sleeping until a slot resumes after quit and relaunch (use a short slot).
- A second app instance focuses the first and opens nothing.
- Report the installer size per platform and what makes it up.
