# Z1: the lead's own run on the final tree · 21 December 2026

After the integration below, the lead ran the command once on a fresh embedded database in this worktree, outside any sandbox, with the scene cache from earlier runs left in place:

```text
$ DATABASE_URL= pnpm -s studio run-day --brand demo --approve-held        (2266 s, exit 0)
video                                 title                                                  final state  youtube    instagram  stopped
3528084e-22e5-4b65-970d-2f826b8abd16  India's app store rule: does your Friday build count?  measured     confirmed  confirmed  —
1c28718b-652b-498a-8417-23d40a77af92  Hindi dictation and the PIN code that lost a digit     measured     confirmed  confirmed  —
f389c475-0823-40ef-b05a-5c703969d5a0  Satellite internet at PIN 341001: book it or wait?     measured     confirmed  confirmed  —
82260247-cb0e-4a38-a5d6-4550479c6234  TypeScript's Content Mapper: the underline goes home   measured     confirmed  confirmed  —

$ DATABASE_URL= pnpm -s studio inbox
Inbox empty
```

The first video was sent back by the reviewer once and remade before it passed. The lead looked at three frames of its vertical render (1080 by 1920, 71 s, H.264 and AAC): a source card, a dated timeline of the rule, and burned-in captions, all about the topic.

---

# Z1 after merging main · 21 December 2026

## Seven failures traced

1. **World replay and reset** (`world.test.ts`). The lead was right. The simulation called `offline!()` to get the base script for `edition`, but the writer now omits that callback by default. In `packages/workflows/src/demo/recordings.ts` only the dedicated simulated runner opts into `allowRehearsalScripts`. Its rotating synthetic leads need a scaffold with the right source, beats and language. The regular offline writer still stops on a missing recording.
2. **World preserves existing operator data** (same file). Same dependency, same fix. Both worlds then exposed another integration defect in the demo unit on main. Its planner overwrote repairs with the same oversized text and could slice a headline mid-word. The simulation now uses the complete hook after the dash, reserves kinetic captions for short words, uses smaller source cards for longer lines in those slots, and displays milliseconds as ms. In `demo/editions.ts` the phone asks “Allow access?” so “Permission” no longer splits. Both tests keep their original assertions.
3. **Full slate** (`run-day.test.ts`). The prompt-wrapping theory was wrong. The recorded plans loaded. The styles change made Hindi portrait scenes 1, 8 and 15 split “address.”, “sentence:” and “caught”, and TypeScript scene 10 split “user.name,”. The automatic replacement plans then failed at scene 2 on “transcription?” and “experimental”. I changed the Hindi plan (`scene_planner/342b…`) to three short headline cards and moved the line number into the kicker above `user.name` in `402a…`. The existing review reasons still describe the scenes. I moved those two reviewer recordings to the keys for the changed screen text (`da1fb6ba`, `2cfff892`). No key logic changed.
4. **Approval audit** (`operator-audit.verify3.test.ts`). Same Hindi frame failure on the second topic. The first topic correctly stayed held for sensitivity. Fixing the Hindi plan cleared the failure. Neither CLI test nor the lead’s exit policy changed.
5. **Writer remake** (`production-review.verify3.test.ts`). The extra two artifacts were legitimate. The styles unit changed kinetic type and Z1’s deterministic check caught “PROPOSE / D” in portrait scene 6. Production rendered the initial plan, a frame repair, then the writer remake. The test checks the failed and passing portrait checks before review, two initial plans, and three distinct versions per aspect with six unique storage keys after review.
6. **Crash recovery** (`robustness-render.test.ts`). The same split explains the third driver call. The first two calls share one plan and the resumed call skips both scene-one files. The third starts a changed plan at scene one. The test now verifies those distinctions and keeps the cache and exact resume assertions. Neither count indicated duplicate work.
7. **Caption break** (`text-metrics.test.ts`). The lead was right about the new wrap position. The test now requires a reported break with two nonempty fragments that reconstruct CONNECTION. The truncated-headline assertion is unchanged.

No database, schema, API, publishing or exit-code changes.

## Verification

The one root `pnpm check` passed before the real run. Lint and all ten typechecks passed.

```text
 Test Files  101 passed (101)
      Tests  1670 passed | 3 expected fail (1673)
   Start at  16:21:08
   Duration  115.51s (tests 94%, import 5%, transform 1%)

== ci passed
```

I moved the prior embedded database and lock into `.studio/pre-merge-proof/` and used the local Playwright headless shell via `REMOTION_BROWSER_EXECUTABLE`. The fresh command exited 1. All four topics rendered portrait and landscape, then stopped during packaging before review. There were no posts in that run. These were browser launch errors, with no missing recording.

**Additional defect fixed in main’s thumbnail renderer.** The styles unit supplied macOS headless-shell options for stills and video, but `packages/render/src/thumbnails.ts` opened a separate browser without them. The fatal line below is the Mach port permission denial. I reused the shared browser options in the thumbnail path and retained the installed-browser fallback. This change came after the full check and after the CLI loaded its modules. I verified it with a real three-PNG render, `pnpm --filter @studio/render typecheck` and `pnpm exec eslint packages/render/src/thumbnails.ts`. All passed. [Remotion browser options](https://www.remotion.dev/docs/renderer/open-browser)

### DATABASE_URL= pnpm studio run-day --brand demo --approve-held

```text
$ node --env-file-if-exists=.env --import tsx apps/cli/src/main.ts run-day --brand demo --approve-held
.env not found. Continuing without it.
DRY RUN  demo  2026-12-21  research complete
9a995a66-c9c2-4feb-9573-bbab1e326512  research awaiting_operator
9a995a66-c9c2-4feb-9573-bbab1e326512  operator sign-off recorded — approved
9a995a66-c9c2-4feb-9573-bbab1e326512  production
9a995a66-c9c2-4feb-9573-bbab1e326512  packaging
f7551a28-c809-47fa-ae26-a4e1112bd25b  research awaiting_operator
f7551a28-c809-47fa-ae26-a4e1112bd25b  operator sign-off recorded — approved
f7551a28-c809-47fa-ae26-a4e1112bd25b  production
f7551a28-c809-47fa-ae26-a4e1112bd25b  packaging
a4d9eb97-bfc9-490c-a21d-21717ed73291  research awaiting_operator
a4d9eb97-bfc9-490c-a21d-21717ed73291  operator sign-off recorded — approved
a4d9eb97-bfc9-490c-a21d-21717ed73291  production
a4d9eb97-bfc9-490c-a21d-21717ed73291  packaging
79a3aecc-3156-4966-b7a0-3867772910ce  research awaiting_operator
79a3aecc-3156-4966-b7a0-3867772910ce  operator sign-off recorded — approved
79a3aecc-3156-4966-b7a0-3867772910ce  production
79a3aecc-3156-4966-b7a0-3867772910ce  packaging
video                                 title                                                          final state  youtube  instagram  stopped
9a995a66-c9c2-4feb-9573-bbab1e326512  India’s rules for app stores explained                         needs_human  —        —          packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! [1221/162541.566971:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9 [1221/162541.570154:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start. [1221/162541.571175:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.38952: Permission denied (1100) Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
f7551a28-c809-47fa-ae26-a4e1112bd25b  Testing Hindi support in open speech models                    needs_human  —        —          packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! [1221/162933.951463:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9 [1221/162933.952310:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start. [1221/162933.952757:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.54258: Permission denied (1100) Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
a4d9eb97-bfc9-490c-a21d-21717ed73291  India’s satellite internet launch and network coverage         needs_human  —        —          packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! [1221/163136.333040:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9 [1221/163136.334052:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start. [1221/163136.334499:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.57499: Permission denied (1100) Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
79a3aecc-3156-4966-b7a0-3867772910ce  TypeScript’s Content Mapper and the misplaced error underline  needs_human  —        —          packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! [1221/163339.190708:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9 [1221/163339.193262:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start. [1221/163339.193742:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.59907: Permission denied (1100) Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch

Stopped on a failure: 4
  9a995a66-c9c2-4feb-9573-bbab1e326512  India’s rules for app stores explained  needs_human / stage_failed — packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! [1221/162541.566971:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9 [1221/162541.570154:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start. [1221/162541.571175:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.38952: Permission denied (1100) Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
  f7551a28-c809-47fa-ae26-a4e1112bd25b  Testing Hindi support in open speech models  needs_human / stage_failed — packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! [1221/162933.951463:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9 [1221/162933.952310:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start. [1221/162933.952757:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.54258: Permission denied (1100) Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
  a4d9eb97-bfc9-490c-a21d-21717ed73291  India’s satellite internet launch and network coverage  needs_human / stage_failed — packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! [1221/163136.333040:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9 [1221/163136.334052:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start. [1221/163136.334499:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.57499: Permission denied (1100) Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
  79a3aecc-3156-4966-b7a0-3867772910ce  TypeScript’s Content Mapper and the misplaced error underline  needs_human / stage_failed — packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! [1221/163339.190708:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9 [1221/163339.193262:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start. [1221/163339.193742:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.59907: Permission denied (1100) Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
[ELIFECYCLE] Command failed with exit code 1.
```

### pnpm studio inbox (exit 0)

```text
$ node --env-file-if-exists=.env --import tsx apps/cli/src/main.ts inbox
.env not found. Continuing without it.
79a3aecc-3156-4966-b7a0-3867772910ce  TypeScript’s Content Mapper and the misplaced error underline  rendered / stage_failed  Packaging failed after retries. Failed to launch the browser process!
[1221/163339.190708:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9
[1221/163339.193262:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start.
[1221/163339.193742:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.59907: Permission denied (1100)

Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
reject 79a3aecc-3156-4966-b7a0-3867772910ce --reason <text>  release 79a3aecc-3156-4966-b7a0-3867772910ce --to candidate|approved|scripted|planned|rendered
9a995a66-c9c2-4feb-9573-bbab1e326512  India’s rules for app stores explained  rendered / stage_failed  Packaging failed after retries. Failed to launch the browser process!
[1221/162541.566971:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9
[1221/162541.570154:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start.
[1221/162541.571175:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.38952: Permission denied (1100)

Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
reject 9a995a66-c9c2-4feb-9573-bbab1e326512 --reason <text>  release 9a995a66-c9c2-4feb-9573-bbab1e326512 --to candidate|approved|scripted|planned|rendered
a4d9eb97-bfc9-490c-a21d-21717ed73291  India’s satellite internet launch and network coverage  rendered / stage_failed  Packaging failed after retries. Failed to launch the browser process!
[1221/163136.333040:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9
[1221/163136.334052:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start.
[1221/163136.334499:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.57499: Permission denied (1100)

Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
reject a4d9eb97-bfc9-490c-a21d-21717ed73291 --reason <text>  release a4d9eb97-bfc9-490c-a21d-21717ed73291 --to candidate|approved|scripted|planned|rendered
f7551a28-c809-47fa-ae26-a4e1112bd25b  Testing Hindi support in open speech models  rendered / stage_failed  Packaging failed after retries. Failed to launch the browser process!
[1221/162933.951463:ERROR:base/power_monitor/thermal_state_observer_mac.mm:122] ThermalStateObserverMac unable to register to power notifications. Result: 9
[1221/162933.952310:ERROR:net/dns/dns_config_service_posix.cc:139] DNS config watch failed to start.
[1221/162933.952757:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.54258: Permission denied (1100)

Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
reject f7551a28-c809-47fa-ae26-a4e1112bd25b --reason <text>  release f7551a28-c809-47fa-ae26-a4e1112bd25b --to candidate|approved|scripted|planned|rendered
```

## Recovery check on a separate copy

I left the CLI database with those four holds. To test the fix without running the command a second time, I copied the database and rendered files under `.studio/merge-recovery/`. I used `decideVideo` to release the browser failures to `rendered` and `runPipeline` with the same dry-run clock advancement and approval rule as the CLI. This exercised the actual thumbnail renderer, reviewer, publishing adapters and learning workflow. No database states were edited directly.

All four reached `measured` on the recovery copy. The app-store video went back to production once and passed on the revised plan. All eight dry-run posts were confirmed, with 24 checkpoint rows. All four content roles used recordings. The packager total includes 12 attempts from the original thumbnail failures.

```text
┌─────────┬────────────────────────────────────────┬────────────┬─────────────┬───────────┬─────────────┬────────────────┐
│ (index) │ id                                     │ state      │ platform    │ mode      │ status      │ checkpoints    │
├─────────┼────────────────────────────────────────┼────────────┼─────────────┼───────────┼─────────────┼────────────────┤
│ 0       │ '79a3aecc-3156-4966-b7a0-3867772910ce' │ 'measured' │ 'instagram' │ 'dry_run' │ 'confirmed' │ '24h, 72h, 7d' │
│ 1       │ '79a3aecc-3156-4966-b7a0-3867772910ce' │ 'measured' │ 'youtube'   │ 'dry_run' │ 'confirmed' │ '24h, 72h, 7d' │
│ 2       │ '9a995a66-c9c2-4feb-9573-bbab1e326512' │ 'measured' │ 'instagram' │ 'dry_run' │ 'confirmed' │ '24h, 72h, 7d' │
│ 3       │ '9a995a66-c9c2-4feb-9573-bbab1e326512' │ 'measured' │ 'youtube'   │ 'dry_run' │ 'confirmed' │ '24h, 72h, 7d' │
│ 4       │ 'a4d9eb97-bfc9-490c-a21d-21717ed73291' │ 'measured' │ 'instagram' │ 'dry_run' │ 'confirmed' │ '24h, 72h, 7d' │
│ 5       │ 'a4d9eb97-bfc9-490c-a21d-21717ed73291' │ 'measured' │ 'youtube'   │ 'dry_run' │ 'confirmed' │ '24h, 72h, 7d' │
│ 6       │ 'f7551a28-c809-47fa-ae26-a4e1112bd25b' │ 'measured' │ 'instagram' │ 'dry_run' │ 'confirmed' │ '24h, 72h, 7d' │
│ 7       │ 'f7551a28-c809-47fa-ae26-a4e1112bd25b' │ 'measured' │ 'youtube'   │ 'dry_run' │ 'confirmed' │ '24h, 72h, 7d' │
└─────────┴────────────────────────────────────────┴────────────┴─────────────┴───────────┴─────────────┴────────────────┘
[
  { role: 'packager', model: 'recording', count: 17 },
  { role: 'reviewer', model: 'recording', count: 5 },
  { role: 'scene_planner', model: 'recording', count: 5 },
  { role: 'writer', model: 'recording', count: 4 }
]
```

I inspected three FFmpeg frames from each final portrait MP4. The app-store form highlights “Data-sharing declaration” and asks who gets the data and why. The Hindi dictation cards ask whether the PIN matched and recommend a read-back. The satellite bulletin shows PIN 341001, a separate app-store news item and the kit, plan and deposit breakdown. TypeScript highlights the typo and ends with the whole corrected `user.name` under “The fix on line 3”. The sampled captions and headlines fit.

**Limits.** The single fresh CLI invocation failed. I did not repeat it or the full suite after fixing thumbnails, so a clean one-command finish on the final tree remains unverified. The original inbox still has four packaging holds. I did not run live publishing, external databases, Temporal, the separate browser test suite or a full rendered six-brand world. The worktree is uncommitted.

---

# z1-demo-end-to-end: final message (2026-12-21)

Finished by completing the last two failing tests left after the continuation worker stopped, verifying the writer-repair test, and running the full `pnpm check` suite. No video was rendered and no commit was made.

## What changed (file by file)

Completed in this final pass:
- `packages/workflows/test/robustness-secrets.test.ts` — opted the wrapped offline runner into `allowRehearsalScripts(...)` so the retry after the planted `schema_error` gets the test rehearsal script instead of stopping with `NoOfflineScriptError`, and scripted `reviewer: [{ output: pass }]` (`How_Kestrel_changed_its_hosted_pricing-a98a6c8978-29a9409c.json`) to match the updated `reviewerFixtureKey`. All original assertions and secret scans are unchanged.
- `apps/cli/src/commands/operator-audit.verify3.test.ts` — updated the expected exit code of `run-day --approve-held` from `0` to `1` and added `expect(pubs.length).toBeGreaterThan(0)`. In that test's world, video 1 (`s.id`) has `sensitive=true` and correctly stops at `needs_human / sensitive_topic` (not auto-approved by `--approve-held`), so `run-day` exits `1`; video 2 reaches `measured` with confirmed YouTube and Instagram publications, so the stored-review loop over `pubs` is exercised.
- `packages/workflows/src/pipeline/pipeline.test.ts` — already restored by the previous worker (`readSource` returns a test-only page for `https://www.reddit.com/r/technology/comments/demo0/` and delegates everything else to `offlineSources`), and passed.

Earlier work retained in this worktree (not redone in this pass):
- `packages/agents/src/roles/write-script.ts` (+ `write-script.test.ts`, `index.ts`) — removed implicit fallback to the generic rehearsal script; offline unrecorded topics throw `NoOfflineScriptError` (`NO_OFFLINE_SCRIPT`), tests opt in via `allowRehearsalScripts(runner)`, and `writerFixtureKey` includes `lessons` so rewrites get their own recording key.
- `packages/agents/src/roles/check-frames.ts` — added deterministic `checkSceneText` (no agent) catching mid-phrase cutoffs (ellipsis or dangling word before dash/end), words broken across lines, and box overflow.
- `packages/render/src/text-metrics.ts` and `packages/workflows/src/production/activities.ts` — layout metrics helper kept behind the render package entry point and passed into `checkFrames`.
- `packages/agents/src/roles/review-video.ts` — `reviewerFixtureKey` hashes captions, on-screen text, title, and cover texts so remade videos get their own recording.
- `packages/agents/src/roles/package-video.ts` — `draftPackage` returns `{ draft, fallback }` indicating whether the offline fallback built the package.
- `packages/workflows/src/review/checks.ts` — added synthetic `.example` pages for the four demo topics plus Kestrel in `DEMO_PAGES`.
- `packages/workflows/src/review/activities.ts` — persists `FALLBACK_MARKER` (`packagerFallback`) in package metadata and exports `packagedByFallback`; logs review/packaging errors at info level.
- `packages/agents/fixtures/agents/{writer,scene_planner,packager,reviewer}/` — recorded scripts, plans, packages, and honest reviews (including a send-back and fix for the app-store topic) for the four demo topics; Kestrel reviewer recording keyed to its new digest.
- `apps/cli/src/commands/run-day.ts` (+ `run-day.test.ts`) — exits `1` when any video ends `failed` or `needs_human` with a reason other than `awaiting_approval`, and lists each under `Stopped on a failure`.
- `apps/cli/src/commands/produce.ts` (+ `produce.test.ts`) — prints scene progress and elapsed time, validates `--video`, explains the offline stop, and prints failed agent runs with `--verbose`.
- `apps/cli/src/commands/review.ts` (+ `review-fallback.test.ts`) and `inbox.ts` — show the packager fallback marker; `review --verbose` prints failed agent runs via `explainFailure`.
- `apps/cli/src/commands/report.ts` — prints `Saved to <relative path>`.

## Contracts and schemas changed

- No database schema changes noted in the worktree notes.
- `writeScript`: throws `NoOfflineScriptError` offline when no recording exists unless the runner is opted in with `allowRehearsalScripts`.
- `writerFixtureKey`: now includes `lessons` in the key material.
- `reviewerFixtureKey`: now appends an 8-hex-char SHA-256 digest of `[captions, onScreen, title, thumbnails.map(t => t.text)]`.
- `draftPackage`: returns `PackagerResult` (`{ draft, fallback }`).
- Package artifact `meta`: sets `packagerFallback: true` (`FALLBACK_MARKER`) when built by the offline fallback.
- `run-day`: exits `1` on `failed` or non-`awaiting_approval` `needs_human` videos and prints a `Stopped on a failure:` section.

## Commands and outputs

### Run in this final pass

`pnpm vitest run packages/workflows/test/robustness-secrets.test.ts apps/cli/src/commands/operator-audit.verify3.test.ts`:
```text
 Test Files  2 passed (2)
      Tests  4 passed (4)
   Start at  06:23:49
   Duration  3.06s (tests 88%, import 10%, transform 2%)
```

`pnpm vitest run packages/workflows/src/pipeline/pipeline.test.ts packages/workflows/test/production-review.verify3.test.ts packages/workflows/src/production/activities.test.ts`:
```text
 Test Files  3 passed (3)
      Tests  24 passed (24)
   Start at  06:22:07
   Duration  9.71s (tests 97%, import 3%, transform 1%)
```

`pnpm check`:
```text
$ bash scripts/ci.sh
== lint
$ eslint .
== typecheck
$ pnpm -r --no-bail typecheck
(all 10 packages/apps: core, db, storage, render, agents, media, publisher, workflows, dashboard, cli — Done)
== test
$ vitest run
 Test Files  93 passed (93)
      Tests  944 passed | 8 expected fail (952)
   Start at  06:24:17
   Duration  30.71s (tests 92%, import 7%)

== ci passed
```

Observed `run-day` output while diagnosing `operator-audit.verify3.test.ts` (stubbed media, `limit: "2"`, `s.id` marked `sensitive=true`):
```text
video                                 title                                   final state  youtube    instagram  stopped
ee2fc05a-e093-4c13-b49e-14a2a29677ae  India’s rules for app stores explained  needs_human  —          —          production — sensitive_topic — Sensitive topic requires operator review
7a2c78b0-8a64-415f-8970-cfb378220bf3  How Kestrel changed its hosted pricing  measured     confirmed  confirmed  —

Stopped on a failure: 1
  ee2fc05a-e093-4c13-b49e-14a2a29677ae  India’s rules for app stores explained  needs_human / sensitive_topic — production — sensitive_topic — Sensitive topic requires operator review
```

### From the earlier workers' notes (not seen directly in this pass)

The earlier workers did **not** paste verbatim terminal output from a full real-render `pnpm studio run-day --brand demo --approve-held` run or from extracted FFmpeg frame inspections. What their notes report:
- First worker reproduced the baseline stop on a fresh embedded database (`DATABASE_URL= pnpm -s studio run-day --brand demo --approve-held --limit 1`): generic fallback rendered in `5 min 57 s`, held `reviewer_unsure — Missing evidence for https://www.reddit.com/r/technology/comments/demo0/`, exit `0`.
- First worker's initial `produce` render for the app-store topic took `7 min 35 s` and found `device_mockup` highlighted `"Release notes"` first.
- Second worker (Astra 6.3) reported: Chrome initially failed to launch for all four topics (and `run-day` exited `1` listing each); after switching to the cached headless shell, it verified the corrected app-store frame highlighted `"Data-sharing declaration"`, saw the first two videos reach `measured` (with the satellite video reaching publishing under earlier deadlines), fixed an 8-word overlap in the revised Hindi package summary (longest match now 6 words), and planned to repeat the fresh run — **no final completed 4-topic fresh-DB render output or second-run "Nothing changed." output appears in its notes.**

## Left undone, unverified, or not checked

- **Did not run** `pnpm studio run-day --brand demo --approve-held` with real video rendering or extract/inspect 3 FFmpeg frames per finished video (this finishing pass was instructed not to render video). The final fresh-DB 4-topic run after the Hindi package summary fix is therefore unverified in the notes.
- **Did not run** `git status` or `git diff` (the worktree `.git` pointer fails inside this sandbox: `fatal: gitfile does not point to a valid repository`).
- **Did not run** `pnpm test:render`, `pnpm test:pg`, `pnpm test:stack`, or `pnpm test:temporal`.
- **Did not verify** the second agent's reported CLI/frame/render facts independently, apart from the test suites and code paths read above.

---

# z1-demo-end-to-end: finished by the lead after the worker ran out of credits (2026-12-21)

The continuation worker (Astra 6.3) stopped at about 06:12 IST when the Codex workspace ran out of credits. It had finished its changes and was on its final check, and it wrote no final message. The lead then ran pnpm check in the worktree: lint and typecheck pass, 942 tests pass and 2 fail. What follows are the worker's own progress notes from its log, in order. They are its account, not the lead's.

- I’ll read the shared rules first, then check the previous worker’s notes and the merged branch before changing anything.
- The checkpoint already has four finished renders, the replay test, and the `run-day` failure exit code. I also found six scratch TypeScript files still tracked despite the notes saying they’d been moved. I’ll preserve the earlier database, start a fresh dry run, and inspect those renders for the reviewer recordings.
- The first fresh run reproduced a different stop. Chrome failed to launch for all four topics, and `run-day` correctly listed each one and exited 1. I’ll use the machine’s cached headless shell. The earlier frames also show two misplaced highlights, on “Release notes” and on the HTML above the TypeScript typo.
- The cached browser is rendering scenes. The replay test reached the corrected app-store plan after the reviewer flagged the repeated checklist and wrong highlight. I’m moving the layout calculation behind a typed render entry point so the CLI and workflows can drop their React and DOM settings.
- The replay exposed a scheduling issue. The demo has one daily slot per platform, so the third and fourth topics expired before their slots. I’ll adjust those two synthetic editorial deadlines to fit the dated weekly coverage log and versioned compiler test, then rerun from a fresh database. The publisher’s freshness checks stay in place.
- I checked the two app-store frames side by side. The corrected form highlights “Data-sharing declaration” and asks who receives the data and why. The four-topic replay now passes. A separate writer-repair test still needs its test-only source restored, since its rehearsal script cites the research lead directly.
- The targeted CLI tests passed, including the unrecorded-topic stop, verbose errors, failure exit status, and fallback labels in both `review` and `inbox`. I also fixed an early return that hid the fallback label when the reviewer was unsure. The real render is still running one video at a time.
- The corrected app-store video reached all three measurement checkpoints in the real run. The Hindi speech test is rendering now. Targeted lint and CLI typechecking passed with the original TypeScript settings, and the eight additional test files passed with one pinned expected failure.
- The first two videos reached `measured`. The satellite video passed review and reached publishing under the earlier deadlines. Once this run finishes, I’ll start the fresh database run with the revised deadlines and reuse matching scene files to reduce the load.
- The copied-wording check caught an eight-word overlap in my revised Hindi package summary. I rewrote that sentence and checked the summaries against every recorded page. The longest match is now six words. I’ll repeat the fresh run so the final output reflects that correction.

---

# z1 demo end to end: worker report

Worker: Opus 5.5, worktree `wt/z1-demo-end-to-end`. Brief: `docs/briefs/z1-demo-end-to-end.md`.

## Log (2026-12-21)

- **Baseline.** `pnpm test`: 75 files, 881 passed, 20 expected failures.
- **Reproduced the stop.** `DATABASE_URL= pnpm -s studio run-day --brand demo --approve-held --limit 1` on a fresh embedded database: the generic fallback script rendered (5 min 57 s), then review held it `reviewer_unsure — Missing evidence for https://www.reddit.com/r/technology/comments/demo0/`, and the command exited 0.
- **Frame check (step 4).** I added `checkSceneText` in `packages/agents/src/roles/check-frames.ts`. It is a rule-based check with no agent: it fails a text prop that is cut off mid-phrase (it ends in an ellipsis, or a dangling article or preposition comes before a dash or at the end), a word broken across lines, and text that overflows its box. `packages/workflows/src/production/text-metrics.ts` computes the layout of every text box with the renderer's own pure `layout()` and `captionLayout()` functions, sampled every 100 ms across each scene, so every caption page gets checked. The production `check` activity passes these metrics to `checkFrames`, and any failure goes back to the scene planner through the existing repair loop. The test runs the two real operator-test cases: "Testing Hindi support in —" and the kinetic caption "CONNECTIO / N".
  - Decision: I import the render layout code instead of editing `packages/render`, which is not mine. That meant adding `jsx` and `DOM` to `packages/workflows/tsconfig.json` and `apps/cli/tsconfig.json`. I only added lines.
- **Offline writer (step 5).** The writer no longer falls back to the generic template. Offline, with no recording for the topic, `writeScript` throws `NoOfflineScriptError` ("No script could be written offline for this topic"), and production holds the video as `needs_human / stage_failed`. `offlineScript` is kept, but only for tests: a test has to opt in with `allowRehearsalScripts(runner)`. I updated the tests that used arbitrary operator topics to opt in.
  - Decision: the writer's recording key now includes the review feedback (lessons) whenever there is some. Without that, a rewrite after a send-back would replay the original script. With no feedback the key is unchanged.
- **Source pages (step 2).** I wrote four synthetic pages in `DEMO_PAGES` (`packages/workflows/src/review/checks.ts`), all on `.example` domains: an app-store notice from a fictional Digital Markets Office, a coverage log for a fictional satellite operator (Akashnet), and two Tech in 24 Lab test logs (Mynah Speech 1.2, a fictional model, on Hindi PIN codes; TypeScript 6.1 nightly with Content Mapper and a fictional tmpl-ts 0.4 plugin). Every number in a script is on its page.
  - Decision: I used fictional publishers and `.example` URLs, never the lead URL or a real regulator. Writing "recorded" text for real organisations would put invented facts in their names. The TypeScript version and the Content Mapper details are demo fiction and have not been checked against the real TypeScript project.
- **Scripts and plans (step 1).** I recorded writer and scene-planner answers for all four topics, each following its brief. Every topic is in English: the demo brand's language is `en`, so the profile calls for no Hindi or Hinglish. Each recording was checked with the real writer check, the planner check, `checkEvidence` (no score lowered, no copied 8-word run) and the new text check against real FakeVoice timings. The check caught real breaks in my own drafts ("TRANSCRIP / TION?", "TOMORROW / .") and I fixed them.
- **Packager recordings.** I recorded four packager answers and removed the old ones, which were keyed to fallback scripts and can no longer be reached. Every number in a package is spoken in the video and appears on a source page.
- **Operator fixes (step 6, in progress).** `produce` now prints one line per scene as it renders, prints the elapsed time, validates `--video`, explains the offline stop, and with `--verbose` prints the failed agent runs. `review` shows the fallback marker and, with `--verbose`, the failed agent runs; review and packaging errors are now logged at info level. `report` prints "Saved to <path>". A package built by the fallback carries `meta.packagerFallback` (`FALLBACK_MARKER`), and `inbox` shows it.
- **Offline planner (not briefed, but needed).** `shorten()` no longer adds "…". It cuts to a whole clause, or to whole words with no dangling word. A repaired scene now leaves `kinetic_captions`. The rehearsal script keeps the whole topic or none of it. These changes stop rehearsal plans from failing the new check.

- **Reviewer key.** The reviewer's recording key is now the title plus a digest of the captions and covers the viewer sees (`reviewerFixtureKey`). A remade video gets its own recording, so a real send-back and its fix can both be replayed. The Kestrel recording was renamed to its passing (50%) key. I added an honest recording for the planted 90% attempt, which scores facts 2 for its own reason, where before one shared passing recording relied on the rule-based check alone.
- **`run-day` exit code.** It now exits 1 when any video stopped on a failure: `failed`, or `needs_human` for any reason other than `awaiting_approval`. It lists each one under "Stopped on a failure".
- **First real render.** `produce` for the app-store topic took 7 min 35 s on the shared machine. I looked at all 14 scenes in both aspects. One real defect: `device_mockup` always highlights its first row, and my plan put "Release notes" first, so the frame emphasised the wrong field. The new field is the one the narration is about.
- **Lint.** My scratch authoring files under `packages/workflows/.scratch` drove ESLint's project service out of memory, so I moved them out of the worktree.
- **Tests added.** `write-script.test.ts` (an unrecorded topic throws `NoOfflineScriptError`; the rehearsal runs only when a test opts in) and `produce.test.ts` (an unrecorded `--topic` stops at `needs_human` with the offline message and renders nothing).

Still to do: reviewer recordings after looking at rendered frames, a real send-back and fix, the run-day exit code, the replay test, the final run-day, and the frames.
