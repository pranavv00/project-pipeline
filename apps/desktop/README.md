# Studio desktop

Build on each target machine with native Node and the workspace's pnpm. The shell has an
isolated npm lock so the repo's offline checks need neither Electron nor a native toolchain.

```sh
pnpm --filter @studio/dashboard build
npm --prefix apps/desktop/shell ci
npm --prefix apps/desktop/shell run package
pnpm exec tsc --noEmit -p apps/desktop
pnpm exec vitest run apps/desktop/test/shell.test.ts
pnpm -C apps/desktop/shell test:temporal
```

The package command downloads checksummed tools on the builder and writes to
`apps/desktop/out/release`. Open Studio there. The Temporal tests need the staged
runtime and binaries. They use temporary data folders and real Temporal servers.
The runtime test substitutes a Node IPC channel for Electron's parent port.

## Local access

From `apps/desktop/shell`, run `pnpm studio inbox`. From the repo root use
`pnpm -C apps/desktop/shell studio inbox`. The ordinary repo script still targets the
development database. The desktop wrapper reads `running.json` in Studio's Electron
userData folder and checks the owner's PID. With the app open it uses the loopback
Postgres socket and Temporal address. With the app closed it opens the same embedded
directory directly. Set `STUDIO_USER_DATA` on the wrapper for a test profile.
The socket grants database access to local processes while Studio runs. The HTTP cookie
protects the dashboard only.

`pglite/`, `objects/`, `brain/`, `providers.json`, `temporal.db` and `keys.enc` belong to
that profile. Keep the encrypted key file with its original system keychain. Studio
refuses to replace an unreadable key pair. The core receives purpose-specific bytes
over IPC. This checkout lacks the workspace key provider that consumes them.
Publishing stays in dry run. The first-run screen reports shell key presence without
copying values into the core. Until the providers catalog is included, the fallback
checks Claude Code and Codex. Installing Studio does not install or sign in to agent CLIs.

## Distribution

- Native Apple Silicon and Intel builds produce a local ZIP without credentials.
  For a signed ZIP and DMG supply a Developer ID Application identity in the keychain
  or via `CSC_LINK` and `CSC_KEY_PASSWORD`. Set `APPLE_API_KEY` to the private .p8
  path, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` for notarytool.
- Native Windows x64 produces a per-user NSIS installer. Supply `WIN_CSC_LINK` and
  `WIN_CSC_KEY_PASSWORD`, or set `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_ENDPOINT`,
  `AZURE_CERTIFICATE_PROFILE`, `AZURE_PUBLISHER_NAME` and Azure Identity credentials.
- Native Linux x64 produces an AppImage. The desktop needs Secret Service or KWallet.
- Packaging never publishes. Release artifacts, blockmaps and matching updater metadata
  go together on GitHub Releases for `pranavv00/project-pipeline`. Keep signing
  identities stable. Do not distribute local unsigned test builds.

## Implementation references

The supervisor follows [T3 Code's backend lifecycle](https://github.com/pingdotgg/t3code/blob/main/apps/desktop/src/backend/DesktopBackendManager.ts)
with [utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process),
[shell-env](https://github.com/sindresorhus/shell-env) and
[safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage).
It starts [Temporal](https://docs.temporal.io/cli/server) and serves the
[Next standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output)
alongside the worker and [PGlite socket](https://pglite.dev/docs/pglite-socket).
The distribution configuration follows Electron's
[signing](https://www.electronjs.org/docs/latest/tutorial/code-signing) and
[updates](https://www.electronjs.org/docs/latest/tutorial/updates) guides,
[electron-builder notarization](https://www.electron.build/docs/features/code-signing/notarization),
[Windows signing](https://www.electron.build/docs/features/code-signing/code-signing-win)
and [electron-updater](https://www.electron.build/docs/features/auto-update).

## Download size

The unsigned macOS arm64 ZIP for 0.1.0 measured **437.7 MiB** (about 1.3 GiB unpacked).
Summing compressed member sizes gives 146.8 MiB of Studio, Next, worker and dependencies,
112.0 MiB of Electron, 91.8 MiB of headless Chrome, 35.5 MiB of FFmpeg and FFprobe,
32.5 MiB of Temporal and 19.1 MiB of ZIP headers and directory records.

| Native target | Download budget in MiB | Evidence |
| --- | ---: | --- |
| macOS arm64 ZIP | 437.7 | Local unsigned build |
| macOS x64 ZIP | ~462 | Estimate |
| Windows x64 NSIS | ~519 | Estimate |
| Linux x64 AppImage | ~486 | Estimate |

Estimates add the difference in compressed upstream binaries to the measured ZIP.
They assume the same runtime and archive overhead. Native dependencies, signatures,
NSIS and squashfs compression will change those numbers. The build prints actual
artifact sizes on each host. Inputs came from [Electron 45.8.2](https://github.com/electron/electron/releases/tag/v45.8.2),
[Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) 159.0.8154.112,
[FFmpeg and FFprobe](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1)
and [Temporal CLI 1.11.0](https://github.com/temporalio/cli/releases/tag/v1.11.0).
