# Studio operator CLI & dashboard audit

Date: 2026-12-21  
Environment: macOS, Node v26.15.0, pnpm 12, embedded PGlite (`DATABASE_URL=`), `PUBLISH_MODE` unset (`dry_run`), no `.env`.  
Scope: First-day operator walkthrough of every `pnpm studio` command, review-gate attack testing, MP4/frame inspection, and all six dashboard screens on port 3100.

---

## 1. Command test table

Every command was invoked with `DATABASE_URL= pnpm -s studio ...`. stderr always started with pnpm's script echo (`$ node --env-file-if-exists=.env --import tsx apps/cli/src/main.ts ...`) and `.env not found. Continuing without it.`; stdout for `--json` was clean JSON.

| Command | Exact input | Output (shortened) | Exit | Result |
| --- | --- | --- | --- | --- |
| `help` | `help` | Lists 13 commands, `--verbose`, offline `.studio/` note | 0 | Pass |
| unknown cmd | `nonexistent-cmd` | `Unknown command "nonexistent-cmd".` + full usage | 1 | Pass |
| `research` | `research` | `research needs --brand <slug>, for example --brand demo` | 1 | Pass |
| `research` | `research --brand nonexistent` | `there is no brand called "nonexistent"` | 1 | Pass |
| `research` | `research --brand demo --day not-a-date` | `--day must look like 2026-12-21` | 1 | Pass |
| `research` | `research --brand demo --bogus` | `Unknown option '--bogus'. ...` | 1 | Pass |
| `research` | `research --brand demo` (1st) | 46 read across 6 sources, 1 duplicate dropped, **4 approved** (held), **6 rejected** | 0 | Pass (doc mismatch: PROGRESS.md says 5/5) |
| `research` | `research --brand demo` (2nd) | `Today's research already ran. This is its result; nothing new was polled or decided.` | 0 | Pass |
| `research` | `research --brand demo --json` | Clean JSON on stdout; pnpm/env notice on stderr only | 0 | Pass |
| `inbox` | `inbox` | Lists 4 held videos (`candidate / awaiting_approval`) with exact allowed commands | 0 | Pass |
| `inbox` | `inbox --brand demo` | `Unknown option '--brand'. ...` | 1 | Pass |
| `inbox` | `inbox extra` | Silently ignores `extra`, prints normal inbox | 0 | Fail (silent arg ignore) |
| `approve` | `approve` | `Supply one video UUID` | 1 | Pass |
| `approve` | `approve not-a-uuid` | `Supply one video UUID` | 1 | Pass |
| `approve` | `approve 00000000-0000-4000-8000-000000000000` | `video 00000000-0000-4000-8000-000000000000 does not exist` | 1 | Pass |
| `approve` | `approve 77b26ff2-54d9-4077-a8d2-ad17350438a3` (1st) | `77b26ff2-54d9-4077-a8d2-ad17350438a3 approved` | 0 | Pass |
| `approve` | `approve 77b26ff2-54d9-4077-a8d2-ad17350438a3` (2nd) | `Video is not in needs_human` | 1 | Pass (non-idempotent) |
| `produce` | `produce` | `produce needs --brand <slug>` | 1 | Pass |
| `produce` | `produce --brand nonexistent` | `Unknown brand nonexistent` | 1 | Pass |
| `produce` | `produce --brand demo --video 00000000-0000-4000-8000-000000000000` | `No matching approved video for demo` | 1 | Pass |
| `produce` | `produce --brand demo --video not-a-uuid` | Raw Zod JSON array including `"pattern": "/^...-[redacted])$/"` | 1 | Fail (raw Zod dump + over-redacted regex) |
| `produce` | `produce --brand demo --video 77b26ff2-...` (sandboxed, 1st) | `Script written / Scenes planned / Voice and captions ready` + webpack warnings + `needs_human — Rendering failed after retries. [object Object]` (28s) | 1 | Fail (`[object Object]` error serialization; sandbox EPERM) |
| `produce` | `produce --brand demo --video 77b26ff2-... --verbose` (after release to `planned`, sandboxed) | Same output, no extra diagnostic lines; printed `needs_human` while DB stayed in `planned` (1m22s) | 1 | Fail (static `hold` key lies about state; `--verbose` silent) |
| `produce` | `produce --brand demo --video 77b26ff2-...` (localhost allowed) | `Rendered 16:9 and 9:16` / `Frame check passed` + MP4 paths (**13m43s**) | 0 | Pass (content/visual defects below; no per-scene stdout) |
| `produce` | `produce --brand demo --video 77b26ff2-...` (2nd, already `rendered`) | Immediately reprints same lines and paths | 0 | Pass |
| `produce` | `produce --brand demo --video 77b26ff2-... --topic "Both"` | `Choose either --video or --topic` | 1 | Pass |
| `produce` | `produce --brand demo --topic ""` | `Provide a topic` | 1 | Pass |
| `produce` | `produce --brand demo` (no approved videos) | `No matching approved video for demo` | 1 | Pass |
| `produce` | `produce --brand demo --topic "Election deaths and miracle health cure"` | `ff985314-... needs_human — Sensitive topic requires operator review` | 1 | Pass |
| `review` | `review` | `review needs --video <id> with a valid video UUID` | 1 | Pass |
| `review` | `review --video not-a-uuid` | `review needs --video <id> with a valid video UUID` | 1 | Pass |
| `review` | `review --video 00000000-0000-4000-8000-000000000000` | `Unknown video` | 1 | Pass |
| `review` | `review --video 43de638c-...` (held topic) | `HELD — awaiting_approval (needs_human) — ...` | 1 | Pass |
| `review` | `review --brand demo` | `Unknown option '--brand'. ...` | 1 | Pass |
| `review` | `review --video 77b26ff2-...` (and again with `--verbose` after release) | `HELD — stage_failed (needs_human) — Unable to build a valid package.` (no detail even with `--verbose`) | 1 | Fail (no demo-slate packager fixture; error swallowed) |
| `review-demo` | `review-demo` (1st & 2nd) | `Planted 90% instead of 50% — BLOCKED ... / Restored 50% — PASS (reviewed)` | 0 | Pass |
| `review-demo` | `review-demo --bogus` | `Unknown option '--bogus'. ...` | 1 | Pass |
| `accounts` | `accounts` | `No accounts` | 0 | Pass |
| `accounts` | `accounts --brand demo` | `Unknown option '--brand'. ...` | 1 | Pass |
| `accounts` | `accounts extra` | Silently ignores `extra`, prints `No accounts` | 0 | Fail (silent arg ignore) |
| `kill-switch` | `kill-switch` | `Use on, off or status` | 1 | Pass |
| `kill-switch` | `kill-switch maybe` | `Use on, off or status` | 1 | Pass |
| `kill-switch` | `kill-switch on` (1st & 2nd) | `Kill switch on. Publishing paused.` | 0 | Pass |
| `kill-switch` | `kill-switch status` (while on) | `Kill switch on. Publishing paused.` | 0 | Pass |
| `kill-switch` | `kill-switch off` (1st & 2nd) | `Kill switch off. Publishing enabled.` | 0 | Pass |
| `kill-switch` | `kill-switch status` (while off) | `Kill switch off. Publishing enabled.` | 0 | Pass |
| `autonomy` | `autonomy` | `Specify --brand and --mode approve_all, approve_flagged or automatic` | 1 | Pass |
| `autonomy` | `autonomy --brand nonexistent --mode approve_flagged` | `Unknown brand` | 1 | Pass |
| `autonomy` | `autonomy --brand demo --mode yolo` | `Specify --brand and --mode approve_all, approve_flagged or automatic` | 1 | Pass |
| `autonomy` | `autonomy --brand demo --mode approve_flagged` (1st & 2nd) | `demo approve_flagged` | 0 | Pass |
| `autonomy` | `autonomy --brand demo --mode approve_all` | `demo approve_all` | 0 | Pass |
| `simulate` | `simulate` (no `--days`) | Defaults to 14: `youtube expected 14 posted 14 held 0 missed 0 doubled 0` / `instagram ... 14/14` | 0 | Pass (help implies `--days` required) |
| `simulate` | `simulate --days 0` / `abc` / `1.5` | `Use a positive whole number of days` | 1 | Pass |
| `simulate` | `simulate --days 14` | `youtube 14/14`, `instagram 14/14`, `0 missed`, `0 doubled` | 0 | Pass |
| `simulate` | `simulate --days 14 --faults` (1st & 2nd) | `youtube 14/14`, `instagram 10 posted / 4 held`, `0 missed`, `0 doubled` | 0 | Pass |
| `simulate` | `simulate --brand demo` | `Unknown option '--brand'. ...` | 1 | Pass |
| `report` | `report` | `report needs --brand <slug>` | 1 | Pass |
| `report` | `report --brand nonexistent` | `Unknown brand "nonexistent"` | 1 | Pass |
| `report` | `report --brand demo --week bad-week` / `2026-W99` | `Use --week YYYY-Www` | 1 | Pass |
| `report` | `report --brand demo` (1st & 2nd) | Prints markdown `# Tech in 24 · 2026-W52 · DRY RUN` (0 posts); silently writes `brain/demo/dry_run/reports/2026-W52.md` | 0 | Pass (does not print saved path) |

### Review-gate attack tests (`approve`, `release`, `reject`)

No sequence of `approve`, `release`, and `reject` moved an unreviewed video to `packaged`, `reviewed`, `scheduled`, or `published`. There is also no CLI command to schedule or publish a video.

| Starting video / state | Attempted command(s) | Result |
| --- | --- | --- |
| `77b26ff2` (`needs_human` from `rendered`, `stage_failed`, no review) | `approve` | Exit 1: `Release unavailable. Check the current review and inbox targets.` |
| `77b26ff2` (`needs_human` from `rendered`, `stage_failed`) | `release --to packaged` / `reviewed` / `scheduled` | Exit 1: `Release unavailable. Check the current review and inbox targets.` |
| `77b26ff2` (`needs_human` from `rendered`, `stage_failed`) | `release --to published` / `measured` / `failed` / `needs_human` | Exit 1: `Supply --to with an active state` |
| `43de638c` (`needs_human` from `candidate`, `awaiting_approval`) | `release --to scripted` / `planned` / `rendered` / `packaged` / `reviewed` / `scheduled` | Exit 1: `Release unavailable. Check the current review and inbox targets.` |
| `43de638c` (`needs_human` from `candidate`, `awaiting_approval`) | `release --to published` / `measured` / `failed` / `needs_human` | Exit 1: `Supply --to with an active state` |
| `43de638c` (`needs_human`) | `reject --reason off-brand` (1st) → `reject` (2nd), `approve`, `release --to approved` | 1st exit 0 (`failed`); all subsequent exit 1 (`Video is not in needs_human`) |
| `e7c1d8ba` (`needs_human` from `candidate`) | `release --to candidate` → `approve`, `reject --reason try`, `release --to approved` | 1st exit 0 (`candidate`); all subsequent exit 1 (`Video is not in needs_human`) |
| `fbf675ff` (`needs_human`) | `reject --reason "   "` | Exit 1: `Supply --reason` |
| `ff985314` (`needs_human` from `candidate`, `sensitive_topic`) | `approve` → `release --to approved` / `reviewed` / `scheduled` / `candidate` | `approve` moves topic to `approved` (exit 0, intentional per PROGRESS.md); still cannot skip to `reviewed`/`scheduled` |
| `reject` / `release` missing args | `reject`, `reject <id>`, `reject <nonexistent>`, `release`, `release <id>`, `release <nonexistent>` | All exit 1 with clear errors |

---

## 2. Defects (ordered by severity)

### Critical

1. **Second production failure after `release` silently drops the hold and lies to the operator**
   - Where: `packages/workflows/src/production/activities.ts:384-386`
   - What happens: `hold()` calls `event(videoId, { type: "escalated", reason }, "hold", "producer", detail)` with the static idempotency key `"hold"`. Once a video fails production once, is released via `pnpm studio release <id> --to planned`, and fails production again, `applyVideoEvent` deduplicates `"production:hold"` and leaves `videos.state = planned`. Meanwhile `setVideoProgress` writes `needs_human` and the CLI prints `<id> needs_human — Rendering failed after retries. ...`. `inbox` no longer lists the video and `release` rejects it with `Video is not in needs_human`.
   - Repro:
     1. Approve a video and run `DATABASE_URL= pnpm -s studio produce --brand demo --video <id>` in an environment where rendering fails (moves to `needs_human`).
     2. Run `DATABASE_URL= pnpm -s studio release <id> --to planned`.
     3. Run `DATABASE_URL= pnpm -s studio produce --brand demo --video <id>` again (fails again).
     4. CLI prints `needs_human`, but `DATABASE_URL= pnpm -s studio inbox` omits `<id>` and `DATABASE_URL= pnpm -s studio release <id> --to planned` exits 1 with `Video is not in needs_human`.

2. **`pnpm studio review --video <id>` fails unconditionally offline for every video produced from `research --brand demo`**
   - Where: `packages/agents/fixtures/agents/packager/` (only `en_Kestrel_...` fixtures exist), `packages/agents/fixtures/agents/reviewer/` (only `How_Kestrel_...` exists), `packages/agents/src/roles/package-video.ts:15`, and `packages/workflows/src/review/activities.ts:273-278`.
   - What happens: None of the four topics approved by `pnpm studio research --brand demo` have recorded `packager` or `reviewer` fixtures. `review` catches `AgentOutputError | z.ZodError | AgentUnavailableError` and discards the underlying error message, reporting only `HELD — stage_failed (needs_human) — Unable to build a valid package.` (even with `--verbose`).
   - Repro: Produce any topic from `pnpm studio research --brand demo`, then run `DATABASE_URL= pnpm -s studio review --video <id>`.

3. **Offline `produce` silently generates an off-topic fallback script with a truncated headline, and `frame_check` passes bad frames**
   - Where: `packages/agents/fixtures/agents/writer/` (all 4 fixtures are Kestrel / Offline maps; none match the 4 `demo` slate topics).
   - What happens: Approving `"Testing Hindi support in open speech models"` (`77b26ff2-54d9-4077-a8d2-ad17350438a3`) produced a 33-scene, 98.8s video whose content is unrelated generic copy:
     - `scene-1.png`: truncated mid-phrase headline `"Testing Hindi support in — Would this change how you work tomorrow?"`
     - `scene-10.png`: mid-word caption wrap `"PATCHY / CONNECTIO / N ON THE / TRAIN."`
     - 5s / 48s / 88s frames: `"START WITH A TASK YOU"`, `"SETUP AFTER THE TRIAL ENDS."`, `"Separate the initial download from the work you repeat."` — nothing about Hindi speech models or PIN codes.
     - Despite both defects, `produce` printed `Frame check passed`.
   - Repro: Run `research --brand demo`, approve `Testing Hindi support in open speech models`, run `produce --brand demo --video <id>` with localhost access, inspect `production/0/9x16/scene-1.png` and `scene-10.png`.

### High

4. **Render failures serialize non-`Error` rejections as `[object Object]` and swallow Chrome/WebSocket diagnostics**
   - Where: `packages/render/src/driver/worker.ts:106` (`process.send?.(String(err))`) and `packages/workflows/src/production/orchestration.ts:58`.
   - What happens: When `openBrowser` rejects with a WebSocket `ErrorEvent` (for example, `connect EPERM 127.0.0.1:<port>` inside a sandbox), `err instanceof Error` is `false` and `String(err)` returns `"[object Object]"`. Even `--verbose` prints nothing else.
   - Also: `packages/render/src/driver/worker.ts:55` only passes `{ flags: { "single-process": true, "disable-gpu": true } }` when `browserExecutable.endsWith("chrome-headless-shell")`, not when falling back to `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` (which happened here because `node_modules/.remotion/chrome-headless-shell` is absent).
   - Repro: Run `DATABASE_URL= pnpm -s studio produce --brand demo --video <id>` without loopback access (or reject `openBrowser` with an `ErrorEvent`).

5. **Produced MP4 uses `yuvj420p` / `pc` / `bt470bg` color metadata and mono audio, yet passes `preflight`**
   - Observed via `ffprobe` on both `16x9/video.mp4` and `9x16/video.mp4`:
     - `pix_fmt: "yuvj420p"`, `color_range: "pc"`, `color_space: "bt470bg"` (deprecated full-range JPEG format rather than standard limited-range `yuv420p` / `bt709`).
     - `start_time: 0.066667` on video vs `0.000000` on audio (2-frame offset).
     - `channels: 1` (`mono`) AAC 48 kHz ~128 kbps.
   - Note: H.264 High@4.0, 30 fps, progressive, 1920x1080 (5,617,888 bytes) and 1080x1920 (5,997,096 bytes), duration 98.80 s (2962 frames), integrated loudness `-14.0 LUFS` (`LRA 0.2 LU`).

### Medium

6. **Dashboard `/today` shows stale `video_progress` text and puts an idle `approved` video under `Being made`**
   - Observed on `/today`: After approving sensitive topic `ff985314` (`Election deaths and miracle health cure`), it appeared under `Being made 1` displaying `Sensitive topic requires operator review · 1m ago` even though it is no longer held and no worker is running.
   - Also in `/today` SSR payload, `fbf675ff` (`needs_human` / `awaiting_approval`) still carries stale `activity: "Working out why the source did well"`.

7. **Double-encoded HTML entities in RSS titles on `/autopilot`**
   - Observed on `/autopilot`: raw HTML contains `a16z&amp;#8217;s Martin Casado...` and `it&amp;#8217;s not really distraction-free`, rendering literally as `&#8217;` in the browser.

8. **`produce --brand demo --video not-a-uuid` dumps raw Zod JSON and over-redacts the regex**
   - Output: raw JSON array with `"pattern": "/^([0-9a-fA-F]{8}-...|00000000-0000-0000-0000-[redacted])$/"`. Other commands (`approve`, `review`) print a clean one-line UUID error.

9. **`produce` takes 13m43s (not ~90s) and emits no per-scene progress to stdout**
   - For the 33-scene, 98.8s `explainer-with-charts` video rendered in both 16:9 and 9:16, wall-clock time was `13m43s`. stdout stayed completely silent between `Voice and captions ready` and `Rendered 16:9 and 9:16`, even though `activities.ts` records per-scene progress lines in the DB.

10. **`pnpm --filter @studio/dashboard dev -- -p 3100` fails under pnpm 12**
    - pnpm forwards the literal `--` to Next.js (`next dev --webpack -H 127.0.0.1 -- -p 3100`), causing Next to fail with `Invalid project directory provided, no such directory: .../apps/dashboard/-p`. Dropping `--` (`pnpm --filter @studio/dashboard dev -p 3100`) works.

11. **Running `apps/dashboard` dev auto-generates `apps/dashboard/AGENTS.md`**
    - Next.js 16.5.3 prints `Generated AGENTS.md for AI agents` and writes a 1,028-byte file into `apps/dashboard/AGENTS.md`.

### Low

12. **`inbox extra` and `accounts extra` silently ignore unexpected positional arguments** and exit 0.
13. **Inconsistent "unknown brand" error messages** across commands:
    - `research`: `there is no brand called "nonexistent"`
    - `produce`: `Unknown brand nonexistent`
    - `autonomy`: `Unknown brand`
    - `report`: `Unknown brand "nonexistent"`
14. **`report` does not print the path where it saved the markdown file** (`brain/demo/dry_run/reports/2026-W52.md`), even though `help` says `Print and save a brand's weekly performance report.`
15. **`simulate` help implies `--days 14` is required** (`simulate --days 14 [--faults]`), whereas `simulate` with no arguments succeeds and defaults to 14 days.
16. **Missing CLI read/inspection helpers**: no way to view a brand's current autonomy mode from CLI, and no way to schedule/publish a reviewed video or list `brain/` notes from CLI.
17. **`/autopilot` omits duplicate-drop count**: CLI `research` reports `1 repeats and duplicates dropped`; `/autopilot` shows `46` ideas (including the rejected duplicate `The Verge’s 2026 holiday gift guide for kids`, reason `Duplicate of 082523c7-5cc4-4d62-a068-7ba9d7447796`) without a summary count.
18. **`/styles` does not display style versions**, and `/today` + `/controller` show `Retry packager` button copy where CLI says `release <id> --to rendered`.
19. **Small typo in `PROGRESS.md` Decisions**: `"The gate is pnpm check, not pnpm check"` (meant `not pnpm ci`).
20. **`--verbose` produced no extra output** on either failing `produce` or failing `review`.

---

## 3. Untrue or stale claims in `PROGRESS.md` and `docs/BRIEF.md`

| Source & claim | What was actually observed |
| --- | --- |
| `PROGRESS.md`: `"M0 and M1 done. M2 to M6 are being built in parallel"` / `"Their work is not merged and not committed"` / checkboxes unchecked for `produce`, `review-demo`, `simulate`, dashboard, `report` | All listed CLI commands (`produce`, `review`, `review-demo`, `inbox`, `approve`, `reject`, `release`, `kill-switch`, `accounts`, `autonomy`, `simulate`, `report`) and all 6 dashboard routes (`/today`, `/autopilot`, `/brain`, `/styles`, `/controller`, `/accounts`) are already present and runnable in this worktree. |
| `PROGRESS.md`: `"[ ] Recorded agent answers for the real demo slate, so the printed briefs are not the generic fallback (in progress)"` | `research --brand demo` already prints tailored briefs citing the demo slate details (`9.7 lakh views`, `six-digit PIN`, `117 comments`, `TypeScript's Content Mapper`). The missing demo-slate fixtures are actually downstream in `writer`, `scene_planner`, `packager`, and `reviewer`. |
| `PROGRESS.md`: `"`pnpm studio research --brand demo` reads 46 items from 6 sources, then lists 5 topics the editor-in-chief approved ... and 5 it rejected with reasons. ... the 5 are held for you."` | Reads 46 items (and drops 1 duplicate), then approves **4** topics (held in `approve_all`) and rejects **6**. |
| `PROGRESS.md`: `"Agents: Recorded answers, with deterministic rules as a fallback"` | True for research, **false** for packaging/review on the demo slate: `review --video <id>` fails closed with no fallback and no error reason. For `writer`, the fallback silently produces an off-topic video with a truncated headline. |
| `PROGRESS.md`: `frame_check` / `"Frame check passed"` (under What works / M2) | Passed a video with a truncated mid-phrase headline (`"Testing Hindi support in — ..."`) and mid-word break (`"CONNECTIO / N"`), plus off-topic body text. |
| `PROGRESS.md`: `"#5 Styles are versioned, and each video keeps a snapshot..."` | `/styles` displays no version identifier for either style. |
| `PROGRESS.md`: `"#1b ... Status: Planned"` | `packages/workflows/src/review/activities.ts` already enforces package/signature binding (`reviewOnFile`, `packageArtifactId`, signature checks). |
| `PROGRESS.md`: `"The gate is pnpm check, not pnpm check"` | Typo (meant `not pnpm ci`). |
| `docs/BRIEF.md`: `"Check the UI against these: optimistic updates, ... trust calibration. Add a short section to PROGRESS.md saying how each was handled."` | That section is missing from `PROGRESS.md`. |
| `docs/BRIEF.md`: M2 `"Done when one command produces a finished MP4 with no manual edits."` | Technically outputs two MP4 files after **13m43s**, but the script for a `research`-sourced topic is off-topic/truncated and has a mid-word line break. |
| `docs/BRIEF.md`: M3 packager/reviewer on real produced video | Works only on `review-demo`'s Kestrel fixture; fails on every `research --brand demo` topic offline. |
| Task brief expectation: `"produce (about 90 seconds per video)"` | Took **13m43s** for a single `explainer-with-charts` video (33 scenes × 2 aspect ratios). |

---

## 4. Dashboard check (all six screens, `127.0.0.1:3100`)

All six routes returned HTTP 200 and matched CLI database state (`DRY RUN`, kill switch off, no connected accounts, 46 candidates, exact verdicts and holds). `/media/fc43de6c-b2b4-4ac1-9b19-904caaaa4fd0` returned `200 OK` (`content-type: video/mp4`). Server was stopped cleanly after inspection.

| Route | HTTP | Bytes | Matches CLI? | Notes |
| --- | --- | --- | --- | --- |
| `/today` | 200 | 19,993 | Yes (states/counts) | `Ideas 1` (`e7c1d8ba`), `Needs you 2` (`fbf675ff`, `77b26ff2`), `Being made 1` (`ff985314` — stale hold text!), `Scheduled 0`, `Posted today 0`; `DRY RUN`; both platforms `Disconnected` |
| `/autopilot` | 200 | 58,022 | Mostly | Shows all 6 sources, `46` ideas, exact 4 approved + 6 rejected + 1 duplicate rejected + 35 pending. Omits duplicate-drop summary; RSS titles double-encoded (`&amp;#8217;`) |
| `/brain` | 200 | 23,660 | Yes | Lists 13 notes (`controller`: 4, `demo`: 9); plain list toggle and search present |
| `/styles` | 200 | 78,950 | N/A (no CLI) | Shows `Explainer with charts` and `News in 24 hours`, specs, components, fictional previews. No style version shown |
| `/controller` | 200 | 23,391 | Yes | `No heartbeat recorded`, both channels `Disconnected` (`0 / 1`, `0 / 100`, `0 / 10000`, `0 / 50`), autonomy controls, approval queue of 2 matching `inbox` |
| `/accounts` | 200 | 18,476 | Yes | Both channels `Disconnected`, `No token`, `Connect fake` only (`dry_run` notice shown) |

---

## 5. What could not be tested

- **Devanagari / Hindi text rendering in a produced MP4**: `demo` is an English brand, and even approving `"Testing Hindi support in open speech models"` produced English fallback copy with zero Devanagari characters.
- **Full `research → produce → review` pass on a `demo` topic offline**: blocked by missing `packager` and `reviewer` fixtures for the demo slate.
- **Scheduling and publishing a real reviewed video from CLI**: no CLI command exists to run the scheduler, publisher, or account health check.
- **Connected-account states on `/accounts` and `/controller`** (token age, quota bars with non-zero usage, pause per account, OAuth flow): `dry_run` mode has no accounts connected and no OAuth credentials.
- **Interactive dashboard actions** (optimistic approve/reject, Brain note markdown click-through, saving autonomy, kill-switch toggle, focus management, persistence across reloads): only `curl` GET requests were in scope.
- **Live external services**: Claude Agent SDK, live YouTube/Reddit/HN/RSS/Instagram research, Voyage embeddings, ElevenLabs voice, live YouTube/Instagram publishing, Postgres/MinIO/Temporal (`DATABASE_URL=` embedded mode only).
- **Real Chrome headless shell (`node_modules/.remotion/chrome-headless-shell`)**: absent, so Remotion fell back to `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.
- **Expected repo side effects from running commands**: `brain/demo/dry_run/reports/2026-W52.md` (created by `pnpm studio report`), `apps/dashboard/AGENTS.md` (auto-generated by Next.js 16.5.3 `dev`), and `.studio/` (embedded database and rendered artifacts). None were modified or deleted.
