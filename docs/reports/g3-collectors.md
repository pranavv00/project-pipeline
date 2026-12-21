# Collector handoff · 21 December 2026

**Logged-out YouTube Shorts fetching worked with intermittent media refusals. Instagram refused logged-out reel discovery.** Instagram account and hashtag collection is disabled even with both switches on. No Instagram login path was added. I removed the temporary video and Instagram opt-ins from the local demo profile. All four collectors are off. Publishing and the vault are unchanged.

I finished the structural reader, added the shared untrusted-input preamble and data block, removed debug logging of local analysis failures, and fixed the transcript check to inspect every string recursively. The installer now builds the optional Vision helper on macOS. I used the [recorded live runs](g3-collectors-verify.md) and local fixtures only in this continuation. No platform calls, reinstall, commit or push.

**Verification** — All 20 focused tests passed. The single permitted full `pnpm check` passed lint and typechecking, then failed one test because the two session settings shared one description. I split the comments in `.env.example` and reran the sole failed file successfully. Every test file has passed across these runs. There is no green full rerun.

## Evidence and operating limits

The [release and installation audit](../../collectors/README.md#release-checks-on-2026-12-21) records the verified tag commits, licences and build files from the earlier run. The [wheel lock](../../collectors/requirements.txt) and [installer](../../scripts/collectors-install.sh) hold the exact hashes. I did not repeat upstream checks online. Budgets count attempts per brand per UTC day, including failures and smoke runs.

| Collector and licence | Recorded result | Spacing and daily budget | Reason and account exposure |
|---|---|---|---|
| [yt-dlp 2026.12.12](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) · Unlicense | Logged out, one CLI watch recorded. A public Short also fetched after intermittent refusals. Other video hosts unverified. | 3–6 s, 6 attempts | One observed job used five requests. The cap limits media traffic. No account supplied. Host or IP restrictions remain possible. |
| [Instaloader 4.16.1](https://github.com/instaloader/instaloader/releases/tag/v4.16.1) · MIT | Logged out, NASA and NatGeo both refused. Zero reels returned, no engagement counts available. | Disabled, 0 targets. Previously 3–6 s and 4 targets. | The login wall makes further requests unproductive. No account supplied. IP blocking remains possible. [Upstream checkpoint reports](https://github.com/instaloader/instaloader/issues/2822) concern signed-in use. |
| [twscrape 0.21.1](https://github.com/vladkens/twscrape/releases/tag/v0.21.1) · MIT | Requires a separate session. No session available, no live posts read. | 3–6 s, 2 targets | Limits signed-in search traffic. [Account suspensions have been reported](https://github.com/vladkens/twscrape/issues/384). |
| [linkedin_scraper 3.1.4](https://github.com/joeyism/linkedin_scraper/releases/tag/v3.1.4) · GPLv3 | Standalone CLI checked. Requires a separate session. No session available, no live posts read. | 3–6 s, static assets 0.4–0.8 s, 1 company | One page can generate many requests. [LinkedIn warns of account restrictions](https://www.linkedin.com/help/linkedin/answer/a1341387). |

X and video allow at most ten requests per job. LinkedIn allows 45 including assets. The first media-host refusal now stops the batch for 15 minutes. A site block or challenge triggers 24 hours of back-off. No rate guarantees account safety. X telemetry is disabled before import. LinkedIn runs exclusively as a separate program because the GPL licence conflicts with package metadata. File permission checks cannot prove whose session is supplied. Never supply a publishing session.

### What came back

- At 04:52 IST the smoke command reported `video | 1 watched`. The old offline reader reported unknown classifications. The status file also says `1 watched` and holds no card. It is a last-result record, not a cumulative counter.
- Three Shorts were selected. For `E-LHnS-93Do` the first CLI attempt reported `host denied`. Manual runs recorded three HTTP 403 responses from googlevideo.com followed by HTTP 206 on a ranged request. The log gives no completed watch results for `3i9-lTXrmro` or `8xdeoWuR0IU`. There are no complete public format cards to reproduce. Three successful watches remain unverified.
- Both Instagram accounts returned HTTP 200 for the profile and home page, then HTTP 401 on `POST /graphql/query` with `"require_login":true` and `"message":"Please wait a few minutes before you try again."` The earlier invalid worker responses were local failures.
- The prior local synthetic video with bundled Whisper English audio produced the card below. [PySceneDetect 0.7.4](https://github.com/Breakthrough/PySceneDetect/releases/tag/v0.7.4) (BSD-3-Clause) detected one cut. FFmpeg remains the fallback.

```json
{"hookFirstTwoSeconds":"unknown","beats":["hook"],"visual":"unknown","captions":"unknown","action":"unknown","likelyDriver":"unknown","seconds":11,"cutsPerMinute":5,"wordsPerMinute":120}
```

The new deterministic reader returned this classification on the offline test with a question cue, three cuts, four frame measurements and one speech pause. This is a test fixture.

```json
{"hookFirstTwoSeconds":"question","beats":["hook","context","evidence","action"],"visual":"presenter","captions":"highlighted","action":"follow","likelyDriver":"curiosity"}
```

The earlier install verified the multilingual small model for [whisper.cpp 1.9.6](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.6) (MIT) by SHA-256. `python3 -I collectors/speech-smoke.py` reported the following sandbox failure.

```text
sandbox_extension_issue_file failed for /usr/bin: 1 (Operation not permitted)
Lekha no usable speech 78 WAV bytes
Samantha no usable speech 78 WAV bytes
```

The separate eSpeak NG trial succeeded for English. Hindi auto-detection failed and forced Hindi recovered one of five keywords. The requested bilingual say test and reliable Hindi transcription remain unverified.

## Commands and output

Earlier `pnpm studio collectors install` output before adding the Swift build step follows. I checked shell syntax and used the existing local installation. A clean reinstall remains unverified.

```text
Whisper small multilingual SHA256 verified
No broken requirements found.
Collector wheels verified (CPython 3.15, macOS arm64)
Chromium headless shell 161.0.8219.4 installed
```

Offline continuation with fixture sources, dry-run publishing and the master switch off, showing selected research lines.

```text
$ pnpm studio collectors status
Global switch off | research fixture
instagram | instaloader 4.16.1 | installed
  demo | off | disabled: logged-out reels require login (HTTP 401) | 2026-12-20T23:21:54.505Z login or challenge
x | twscrape 0.21.1 | installed
  demo | off | COLLECTORS_ENABLED is off | never run
linkedin | linkedin_scraper 3.1.4 | installed
  demo | off | COLLECTORS_ENABLED is off | never run
video | yt-dlp 2026.12.12 | installed
  demo | off | COLLECTORS_ENABLED is off | 2026-12-20T23:35:31.439Z 1 watched

$ pnpm studio collectors test
instagram | disabled: logged-out reels require login (HTTP 401)
x | COLLECTORS_ENABLED is off
linkedin | COLLECTORS_ENABLED is off
video | COLLECTORS_ENABLED is off

$ pnpm studio research --brand demo
Today's research already ran. This is its result; nothing new was polled or decided.
  official total  55 read, 0 watched
  licensed total  2 read, 0 watched
  1 repeats and duplicates dropped
Topics the editor-in-chief approved: 4

$ pnpm exec vitest run packages/agents/test/{watch-structure,collectors,scout-wide}.test.ts
Test Files  3 passed (3)
Tests  20 passed (20)

$ pnpm check
Test Files  1 failed | 90 passed (91)
Tests  1 failed | 946 passed | 8 expected fail (955)

$ pnpm exec vitest run packages/core/test/env-example.test.ts
Test Files  1 passed (1)
Tests  1 passed (1)
```

## Files and contracts across the checkpoint and continuation

- `collectors/README.md` records the release audit, setup, limits and host findings. `collectors/requirements.txt` pins 39 wheels. `scripts/collectors-install.sh` installs the private environment, browser, model and optional Vision executable.
- `collectors/worker.py` runs isolated video, scene and X jobs and rejects Instagram discovery. `collectors/browser/sitecustomize.py` limits standalone LinkedIn browser requests. `collectors/speech-smoke.py` checks local voices. `collectors/frame-signals.swift` returns local face and text boxes.
- `packages/agents/src/scout/collectors/process.ts` validates private session paths, starts bounded workers with scrubbed environments and validates JSON values or errors. Its sibling `index.ts` handles URL validation, switches, deduplication, status, limits and breakers.
- `packages/agents/src/watch/index.ts` accepts capped public downloads and cleared media, extracts frames and speech timing, guards prompts and overlap, and deletes temporary files in a finally block. `structure.ts` derives categorical estimates and numeric or boolean measurements. `public.ts` reserves attempts and stores validated cards and watched counts on live polls.
- `FormatCard` adds optional `reading` (agent or structural), `refine` (fields to confirm) and `signals` (first-two-second flags, pauses, frame count and measured shares). Structural estimates can be wrong. Transcript and OCR wording are excluded from cards. Scene jobs return cut times in seconds. No database migration.
- `packages/core/src/brand.ts` adds optional `profile.collectors.{video,instagram,x,linkedin}` and `sources.linkedinCompanies`. Missing switches mean off. `.env.example` documents `COLLECTORS_ENABLED=false`, `X_BURNER_SESSION` and `LINKEDIN_BURNER_SESSION`. `packages/workflows/src/runtime.ts` provides the collector service, live sources and model default and preserves explicit demo preferences.
- `apps/cli/src/commands/index.ts` registers `collectors.ts` for status, install and test. `research.ts` runs public watching for live polls, displays tier totals and watched counts, and explains the Instagram restriction. Replays reuse stored counts.
- `packages/agents/test/collectors.test.ts` covers both gates on a fresh seed, recorded refusals, private file checks, deduplication, quotas and watch replay. `scout-wide.test.ts` covers timing, prompt isolation and cleanup. `watch-structure.test.ts` covers measured structure, missing evidence and recursive overlap.

The lock targets Apple Silicon and CPython 3.15. Worker isolation is process-level with application guards. It provides no OS-wide filesystem or network sandbox. Public watching runs after CLI research. Temporal scouting retains its owned-media filter. The outer scout breaker still shares source keys across tiers, with separate inner collector breakers.
