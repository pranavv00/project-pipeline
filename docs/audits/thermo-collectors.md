# Thermo-nuclear review: wt/g3-collectors @ 1dd4b39

Scope: `git diff main...HEAD` in `/Users/apple/Developer/Next Startup/piepline-wt/g3-collectors` (23 files). Checked against the hard rules in `docs/briefs/g3-collectors.md` and the 2026-12-21 decision in `PROGRESS.md`. I only read code, except for one run: `pnpm exec vitest run packages/agents/test/collectors.test.ts` passed 8 of 8. No collector was run and no network request was made. There is no PR for the branch, so there was no review thread to check.

## Verdict

**Safe to merge once finding 1 is fixed.** Every hard rule held: I could not build a path that breaks any of them. Finding 1 is a bug that anyone who turns on the X or LinkedIn collector would hit, and it disables an official source. Finding 2 should be fixed in the same pass. The rest can wait.

## Findings, most serious first

### 1. Medium: the X and LinkedIn collectors share the official sources' breaker, so a collector block turns the official X or LinkedIn source off
- Evidence: `packages/agents/src/scout/breaker.ts:15-17` keys the breaker by `source.kind` alone. The new collector sources use `kind: "x"` and `kind: "linkedin"` (`packages/agents/src/scout/collectors/index.ts:189-195`). The official sources use the same kinds: X posts (`feeds.ts:49`) and LinkedIn feeds (`syndicated(http,"linkedin")`).
- Path: the burner session hits a challenge. `run()` returns 429 with `retry-after: 86400` (`index.ts:164`). `requestWithin` throws `Limited`. `poll` rethrows it. `attempt()` catches it, sets `reset`, and saves `saveBreaker(brand, "x", retryAt = reset)` (`breaker.ts:184-193`). For the next 24 hours, the official X API source for that brand comes back as `skipped_breaker_open`.
- The same thing happens in three more cases:
  - Three ordinary collector failures close the official source for 15 minutes.
  - A smoke test the same UTC day uses one of the 2 X units. The research poll then hits `Limited(midnight)` on its second target and closes official X until midnight.
  - The half-open trial is shared, so one source's trial blocks the other.
- The breaker the collector writes itself (`collector:x`, `index.ts:134`) is separate, which shows the intent was to keep them apart.
- Rule: "the circuit breaker … per collector". Publishing and the official sources should be unaffected.
- Fix: in `pollKey`, key by tier for non-official tiers, for example `tier === "collector" ? "collector:" + kind : kind`. Add a test where a collector challenge leaves the official `x` breaker closed.
- Confirmed by reading only.

### 2. Low to medium: an interrupted run leaves a detached worker running and its job directory never gets deleted
- Evidence: `process.ts:146-151` spawns the worker with `detached: true`, so Ctrl-C (SIGINT to the foreground group) does not reach it. Nothing in `apps/cli/src` or `packages/agents/src` handles SIGINT or SIGTERM, and nothing sweeps old `job-*` or `studio-watch-*` directories at startup (I grepped for both).
- Path: the operator presses Ctrl-C during `pnpm studio research` or `collectors test`. Node exits without running the `finally` that calls `rm(cwd)`. The Python worker keeps going: no 120-second timer kills it any more, and RLIMIT_CPU counts only CPU time, not time spent waiting. What it leaves behind:
  - the downloaded `clip.mp4` in `.studio/collectors/video/job-*/`
  - the copy in `.studio/collectors/studio-watch-*/`
  - for X, twscrape's `research.db` in `.studio/collectors/x/job-*/`, which holds the burner `auth_token` and `ct0`
- Rule: "the file is deleted on every path including errors and timeouts". `collectors/README.md` mentions leftovers after "a hard host crash", but an ordinary Ctrl-C causes them too, and no code removes them.
- Fix:
  - At the start of `worker()`, remove stale `job-*` and `studio-watch-*` directories under `base`.
  - Optionally, on SIGINT and SIGTERM, kill the child process groups that are still running.
- Confirmed by reading only. Within a normal run, the error and timeout paths do delete everything: `finally rm(cwd)` in `process.ts:229-231` and `rm(dir)` in `watch/index.ts:271-273`.

### 3. Low: LinkedIn's Chromium starts in its own process group, so the group kill and the memory watchdog do not cover it
- Evidence: Playwright starts the browser with `detached: process.platform !== "win32"`. I checked this in the installed driver: `playwright/driver/package/lib/coreBundle.js` at about line 10448. So `process.kill(-child.pid)` (`process.ts:155`) kills Python and the Node driver but not Chromium. `check_memory` in `collectors/browser/sitecustomize.py:27-31` reads only Python's own RSS. RLIMIT_CPU and RLIMIT_FSIZE are inherited, so those limits still apply to Chromium.
- Chromium almost certainly exits when its DevTools pipe closes. I did not confirm that.
- Rule: "a memory limit where the platform allows". On macOS a memory limit for Chromium is not enforced.
- Fix: accept and document it, or have `sitecustomize` record the browser's PID so it can be killed directly.
- Confirmed by reading only.

### 4. Low: users who never turn on collectors see a behaviour change after `collectors install`
- `runtime.ts:138` now reads `whisperModel: env.WHISPER_MODEL || model`. The official live Graph watch (`research/activities.ts:140`) therefore runs Whisper whenever `.studio/collectors/ggml-small.bin` exists.
- `watch/index.ts:118-128` runs `.studio/collectors/bin/frame-signals` on every watch, the official one included, whenever that file exists.
- Both run locally and offline, and their output reduces to flags. This is a change in behaviour, not a leak.
- The live analyst prompt also changed: it now gets a structural reading inside a data block, and the stored card gains the optional fields `reading`, `refine` and `signals`. The only consumer, `activities.ts:251`, parses these with the same `FormatCard` and accepts them.
- With no model or helper file present, nothing changes.
- Confirmed by reading only.

### 5. Info
- **Scene jobs skip both switches.** `watch/index.ts:205-212` runs `worker({kind:"scenes"})` directly, outside `run()`. It runs only when `publicClip` is set, and only the two gated callers set it (`research.ts:47`, `collectors.ts:83`). The job is local and makes no network request.
- **`collectors install` is not behind either switch.** `collectors.ts:25-33` runs only when typed explicitly, with `env: {PATH}` only. It fetches files over the network, and every download is checked against a hash (see rule 4).
- **The LinkedIn session path is visible in `ps`.** It is passed on the command line (`process.ts:137-138`). Only the path is visible, not the contents.
- **`safeCard` can reject a valid card.** It drops a card when six enum words appear in the transcript in the same order (the test at `scout-wide.test.ts` shows this). The card is lost, but nothing leaks.

## Hard rules, one at a time

1. **Publishing accounts, the vault, `@studio/publisher`: no break found.**
   - `@studio/agents` depends only on `@studio/core` and `@studio/db`. Nothing in `scout/collectors/` or `watch/` imports the publisher.
   - `runtime.ts` passes `collectors(ledger, env)`, which reads only `COLLECTORS_ENABLED`, `X_BURNER_SESSION` and `LINKEDIN_BURNER_SESSION`. It touches only `research_windows`, `quota_ledger` and the breaker table. The vault lives in the publisher (`packages/publisher/src/vault.ts`).
   - Studio publishes only to YouTube and Instagram. The video job runs with no cookies, a temporary HOME and no config. Instagram is refused before any dispatch.
   - The X worker accepts only `{auth_token, ct0}`. `sitecustomize` refuses LinkedIn session state that holds any cookie outside linkedin.com.
   - The code cannot tell whose session a file is. The README says so.

2. **Separate process, clean environment, own directory, time limit, zod-validated output: holds, apart from findings 2 and 3.**
   - **Environment.** The child's env is built from scratch: `HOME`, `TMPDIR` and `PATH=/usr/bin:/bin`, plus `TWS_*` for X or the Playwright and `PYTHON*` variables for LinkedIn (`process.ts:126-136`). Node does not merge in the parent's env, so `ANTHROPIC_API_KEY`, `VAULT_KEY`, `DATABASE_URL` and the OAuth settings cannot reach the child. The ffmpeg, whisper and vision helpers get only `PATH`, `HOME` and `TMPDIR` (`watch/index.ts:68-74`).
   - **Working directory.** Each job runs in its own 0700 directory from `mkdtemp`, under `.studio/collectors/<kind>/`.
   - **Hang.** At 120 seconds, or when the poll deadline aborts, the whole process group gets SIGKILL and the job reports "timeout or resource limit".
   - **Huge output.** Over 512,000 characters, the group is killed.
   - **Output that is not JSON.** The job reports "worker printed no result". stderr is ignored.
   - **Error text.** The envelope uses a strict union. Error strings are limited to a fixed list or a bare exception class name, so no text from a remote site reaches a log.
   - **Children of the child.** They share the group and are killed with it, except Chromium (finding 3).
   - **Limits inside Python.** RLIMIT_FSIZE is 128 MB and RLIMIT_CPU is 90 seconds. A memory watchdog sits on top.

3. **Off by default, twice: holds on every path.**
   - **Scout sources.** They are registered only when `enabled` (`index.ts:235`) and only in live mode (`runtime.ts:134-137`). `isConfigured` and `run()` both call `reason()`, which checks the global switch, the brand being paused, the brand switch, the session file and the install.
   - **Public watching.** `research.ts:37` checks live mode and `enabled`. `public.ts:38` checks `reason("video")`. `run()` checks again before downloading.
   - **`collectors test`.** It calls `reason()` per kind, and `run()` checks again.
   - **Default research.** `SOURCES_MODE` defaults to `fixture` (`core/src/config.ts:28`), so no collector source is added and `watchPublic` is skipped. `pnpm studio research --brand demo` stays offline.
   - **Demo seed.** The switches it keeps are only the ones already stored in the database.

4. **Dependencies: good.**
   - Every one of the 39 wheels is pinned with a sha256. The installer uses `--require-hashes --only-binary=:all: --isolated` with `-I`, so no setup.py or other build code runs.
   - Everything installs into the venv under `.studio/collectors`, which is gitignored. Nothing installs globally.
   - The Whisper model is pinned to a Hugging Face revision and checked against its SHA-256 before `mv`. The Chromium zip is checked before it is unzipped.
   - `curl -q --proto =https`.
   - yt-dlp runs with `js_runtimes={}` and `remote_components=set()`, so it executes no remote code.
   - FFmpeg and whisper-cli are assumed to come from Homebrew already. The README says so.
   - Small point: the second `trap` replaces the first. This is harmless because the model temp file has already been moved by then.
   - **`sitecustomize.py`.** It loads only in the LinkedIn child, through `PYTHONPATH` (that run uses `-sP`, not `-I`). It does three things:
     - Checks the session file: there must be an `li_at` cookie, every cookie must be for linkedin.com, and every origin must be www.linkedin.com.
     - Sets CPU and file-size limits and a 1 GB RSS watchdog.
     - Patches `Browser.new_context`. I checked that linkedin_scraper 3.1.4 creates its contexts only through that call, including `load_session`. Service workers are blocked, every request is routed, anything not HTTPS on `*.linkedin.com` or `*.licdn.com` is aborted, media and images are aborted, login, challenge and authwall paths exit, there is a 45-request cap with jitter, and 401/403/429/999 exits.
     - Any failure inside it exits the process with `os._exit(6)`. It is safe. One exception: WebSocket traffic is not routed. That traffic would still come from LinkedIn pages.

5. **What is downloaded and what is kept: holds, apart from finding 2.**
   - **Allowed hosts.** `publicVideo` rebuilds every URL in canonical form (YouTube, Instagram, X, LinkedIn only; no port, user info or tracking parameters). yt-dlp is limited to the Requests handler (`worker.py:239-240`) and four extractors. `HTTPAdapter.send` is patched, so every request, including each redirect hop that requests follows, passes through `before()`: HTTPS on port 443 only, a domain allowlist, challenge markers, a cap of 10 requests, and a 3–6 second delay. `urlopen` also forces HTTPS. twscrape uses httpx with `follow_redirects`, and every hop goes through the patched transport, which also stops on any status of 300 or above.
   - **Size.** Format filters keep each stream under 10 MB, `max_filesize` is 64 MB, RLIMIT_FSIZE is 128 MB, and zod checks the reported size against `stat` (`process.ts:218-224`).
   - **Duration.** yt-dlp's `match_filter` allows at most 180 seconds, and ffprobe is checked with zod for at most 180 seconds.
   - **Deletion.** The file is deleted on success, error and timeout.
   - **`safeCard`.** I could not get wording past it: `FormatCard` is a strict object of enums, numbers and booleans, so the schema already blocks free text. `safeCard` is a second check.
   - **OCR text.** It is parsed with zod (64 frames at most, 2,000 characters per box), used only for regex flags and counts in `structure.ts`, and thrown away.
   - **The transcript.** It stays local. Only booleans and segment timing leave Whisper. The agent's data block holds numbers and enums only.
   - **Later prompts.** The stored card later reaches the format-brief prompt (`activities.ts:251-261`) as enums and numbers only.
   - **Frames.** Frames still go to the live analyst as images, as they already did on main, with an untrusted-data system prompt and no tools.

6. **Untrusted input: no new path found.**
   - X and LinkedIn post text becomes `SourceItem.title`, capped at 512 characters, and follows the existing RSS-title path into the data block.
   - Every process start uses an argument array with no shell. Brand inputs are checked by regex (`linkedinCompanies`, `xAccountIds`). The scenes job and the vision helper get only paths Studio built itself.
   - ffmpeg's stderr (which can contain clip metadata) is used only for timestamp regexes. When ffmpeg fails, its error is reduced to "analysis failed" or "analysis unavailable".

7. **Session files: no break found.**
   - `burner()` (`process.ts:23-42`) requires an absolute path. The real path must be outside the repo. It uses `lstat` on the path as given, so a symlink is refused. It also requires a regular file with exactly one link, owned by the current user, with no group or other permission bits, and at most 64 KB.
   - The contents are read only by the Python child. Errors become a fixed category or an exception class name, never the content. The contents never reach the database: twscrape's `research.db` sits in the job directory, which is deleted (see finding 2 for the exception), and nothing reaches an agent.
   - If the path points at some other private file, the job fails: the X worker requires exactly `{auth_token, ct0}`, and the LinkedIn check exits with code 3.

8. **`frame-signals.swift`: fine.**
   - `scripts/collectors-install.sh:42` compiles it from the repo source with `xcrun swiftc`, to `.studio/collectors/bin/frame-signals`.
   - It is given only the JPEG paths in a private watch directory, a clean environment, a 90-second SIGKILL limit and a 4 MB output buffer.
   - It runs Apple Vision on the device and makes no network request. Its output is checked with zod.

9. **Changes for users who never turn collectors on: findings 1 and 4, plus small items.**
   - Live mode wraps the official instagram, x and linkedin sources in `withOfficial`, which changes nothing about how they behave.
   - Startup runs one extra SELECT, plus an UPDATE when switches are stored.
   - `collectors` is added to the help list.
   - The Sources report gains a label for the Instagram collector.
   - `BrandProfile` gains `collectors` (a strict object) and `linkedinCompanies`.

## What I did not get to
- I did not run typecheck, lint or the full test suite. I ran only `collectors.test.ts`, which passed.
- I did not confirm at runtime whether Chromium outlives its pipe (finding 3), or whether Playwright's route hooks catch every redirect hop inside Chromium.
- I did not read every module in the yt-dlp extractors or twscrape beyond the parts where they send requests and pick their backend.
- I did not check the wheel hashes against PyPI, because that needs network access.
