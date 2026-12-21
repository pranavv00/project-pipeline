Implemented the collector infrastructure, installed the pinned dependencies, and extended watching. **The offline checks pass. Live platform verification remains incomplete.**

Publishing and the vault are untouched. All collector switches are back off.

## Live findings

| Collector | Verified release | Licence | Real result |
|---|---|---|---|
| Instagram | [Instaloader 4.16.1](https://github.com/instaloader/instaloader/releases/tag/v4.16.1) | MIT | NASA account attempted logged out. No usable reels returned. |
| Video | [yt-dlp 2026.12.12](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) | Unlicense | First YouTube attempt returned an unusable response. Two subsequent URLs were stopped by the cooldown. |
| X | [twscrape 0.21.1](https://github.com/vladkens/twscrape/releases/tag/v0.21.1) | MIT | Disabled because no burner session was available. |
| LinkedIn | [linkedin_scraper 3.1.4](https://github.com/joeyism/linkedin_scraper/releases/tag/v3.1.4) | GPLv3 | Standalone CLI verified. Disabled because no burner session was available. |

The first live run exposed a bug in my Zod validator that discarded error-only worker responses. I fixed it and added a regression test, but the original platform error details were lost. I cannot establish whether Instagram or YouTube actually issued a challenge. I retained the recorded cooldowns.

**No public video format cards or Instagram engagement counts were recovered.**

## Watching and transcription

Installed the [whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.6) multilingual small model, verified its SHA-256, and installed [PySceneDetect 0.7.4](https://github.com/Breakthrough/PySceneDetect/releases/tag/v0.7.4), BSD-3-Clause.

A real local test using generated video frames and the bundled Whisper English audio produced this format card.

```json
{
  "hookFirstTwoSeconds": "unknown",
  "beats": ["hook"],
  "visual": "unknown",
  "captions": "unknown",
  "action": "unknown",
  "likelyDriver": "unknown",
  "seconds": 11,
  "cutsPerMinute": 5,
  "wordsPerMinute": 120
}
```

PySceneDetect found one cut. The offline analyst left visual classifications unknown. Temporary media was deleted.

macOS `say` failed in the sandbox for both voices.

```text
sandbox_extension_issue_file failed for /usr/bin: 1 (Operation not permitted)
Lekha no usable speech 78 WAV bytes
Samantha no usable speech 78 WAV bytes
```

I additionally tested temporary, separately executed eSpeak NG synthesis. English transcription succeeded. Hindi auto-detection failed, and forcing Hindi recovered only one of five checked keywords. Hindi quality remains unverified.

## Limits and account risk

| Collector | Request spacing | Daily brand budget | Risk |
|---|---|---:|---|
| Instagram | 3–6 seconds | 4 targets | Logged-out restrictions and IP blocking. Login checkpoints are [documented upstream](https://github.com/instaloader/instaloader/issues/2822). |
| Video | 3–6 seconds | 6 attempts | Availability and IP restrictions. No account credentials supplied. |
| X | 3–6 seconds | 2 targets | High. [Account suspensions have been reported](https://github.com/vladkens/twscrape/issues/384). |
| LinkedIn | 3–6 seconds, 0.4–0.8 seconds for static assets | 1 company | High. [LinkedIn explicitly warns of account restrictions](https://www.linkedin.com/help/linkedin/answer/a1341387). |

These conservative budgets limit request fan-out and account exposure. They cannot guarantee account safety. Each non-browser job also has a ten-request ceiling. LinkedIn has a 45-request ceiling including assets.

I found machine-ID telemetry in twscrape and disabled it before import. LinkedIn’s licence contradicts its package metadata, so it runs exclusively as a separate program.

## Commands and results

`pnpm studio collectors install`

```text
Whisper small multilingual SHA256 verified
No broken requirements found.
Collector wheels verified (CPython 3.15, macOS arm64)
Chromium headless shell 161.0.8219.4 installed
```

`pnpm studio collectors status`

```text
Global switch off | research fixture
instagram | instaloader 4.16.1 | installed
x | twscrape 0.21.1 | installed
linkedin | linkedin_scraper 3.1.4 | installed
video | yt-dlp 2026.12.12 | installed
```

`COLLECTORS_ENABLED=true pnpm studio collectors test` with temporary demo profile opt-ins

```text
instagram | invalid response (back off until 2026-12-21T23:10:10.589Z)
x | missing or unsafe X_BURNER_SESSION (private file outside repo)
linkedin | missing or safe LINKEDIN_BURNER_SESSION (private file outside repo)
video | invalid response (back off until 2026-12-21T23:10:25.013Z)
```

`pnpm studio research --brand demo`

```text
official total  55 read, 0 watched
licensed total  2 read, 0 watched
1 repeats and duplicates dropped
Topics the editor-in-chief approved: 4
```

A second invocation correctly replayed the existing result.

`pnpm check`

```text
Test Files  76 passed (76)
Tests       886 passed | 20 expected fail (906)
== ci passed
```

## Files and contracts

- [collectors/README.md](collectors/README.md) — verified release commits, installation guidance, operating limits and isolation caveats.
- [collectors/requirements.txt](collectors/requirements.txt) — 39 exact wheel pins with SHA-256 hashes.
- [scripts/collectors-install.sh](scripts/collectors-install.sh) — isolated environment, model verification and browser installation.
- [collectors/worker.py](collectors/worker.py) — Instagram, X, video downloading and scene detection workers.
- [collectors/browser/sitecustomize.py](collectors/browser/sitecustomize.py) — LinkedIn browser request restrictions.
- [collectors/speech-smoke.py](collectors/speech-smoke.py) — reproducible macOS speech check.
- [Collector adapters](packages/agents/src/scout/collectors/index.ts) and [process runner](packages/agents/src/scout/collectors/process.ts) — switches, quotas, breakers, deduplication, worker isolation and response validation.
- [Watching](packages/agents/src/watch/index.ts) and [public watching](packages/agents/src/watch/public.ts) — capped temporary media, speech, scene pacing, format cards and watch reservations.
- [Brand schema](packages/core/src/brand.ts) — optional `profile.collectors.{instagram,x,linkedin,video}` and `sources.linkedinCompanies`.
- [Runtime](packages/workflows/src/runtime.ts) — collector service, live source registration and default local model.
- [CLI registration](apps/cli/src/commands/index.ts), [collector commands](apps/cli/src/commands/collectors.ts) and [research](apps/cli/src/commands/research.ts) — installation, status, smoke tests and public-watch reporting.
- [.env.example](.env.example) — `COLLECTORS_ENABLED`, `X_BURNER_SESSION`, `LINKEDIN_BURNER_SESSION`.
- [Tests](packages/agents/test/collectors.test.ts) — switches, session permissions, URL validation, deduplication, budgets, cooldowns, replay and error handling.

No database migration or format-card schema change was needed.

## Remaining limitations

- Public watching currently runs through the research CLI after scouting. The existing Temporal scouting activity still has its original owned-media filter. I stayed within the supplied file boundary.
- The existing outer scout breaker still shares source keys across tiers. Collectors have additional independent breakers.
- Isolation uses separate processes and application-level restrictions. It does not provide a full operating-system filesystem or network sandbox.
- The dependency lock targets this Mac’s CPython 3.15 and Apple Silicon environment.
- Live authenticated collection, three successful public video watches, Instagram reel counts and reliable Hindi transcription remain unverified.

All changes are in the working tree. No commit or push was made.