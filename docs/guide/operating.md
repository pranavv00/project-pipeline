# Operating Studio

Run commands from the repository root. The examples use separate disposable databases. Unless a line says otherwise, the outputs were recorded on 21 December 2026 at `88fda6d`. Use the IDs in your own inbox. Stop the dashboard before opening the same embedded database. For simultaneous access use Postgres.

## Rehearse a day

The first command stops for decisions. The second was run on another clean database and signs off ordinary approval requests, including the final package. Use it only for a rehearsal.

```bash
pnpm studio run-day --brand demo
```

Exit 0.

```text
DRY RUN  demo  2026-12-21  research complete
7732beb3-5f80-4025-b8f3-86a8338035a1  research awaiting_operator
7732beb3-5f80-4025-b8f3-86a8338035a1  pnpm studio approve 7732beb3-5f80-4025-b8f3-86a8338035a1
```

```bash
pnpm studio run-day --brand demo --approve-held
```

Exit 1.

```text
DRY RUN  demo  2026-12-21  research complete
video                                 title                                                          final state  youtube  instagram  stopped
3a3daf27-af9f-46ef-834c-1a23d09d6e24  India’s rules for app stores explained                         needs_human  —        —          production — stage_failed — Rendering failed after retries. Error: Failed to launch the browser process! Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
15c487cb-5050-4316-bbe0-b738345f8bc4  India’s satellite internet launch and network coverage         needs_human  —        —          packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
4627ec38-b250-434c-804e-2b9fb55df848  TypeScript’s Content Mapper and the misplaced error underline  needs_human  —        —          packaging — stage_failed — Packaging failed after retries. Failed to launch the browser process! Troubleshooting: https://remotion.dev/docs/troubleshooting/browser-launch
Stopped on a failure: 4
Error: Closed with null signal: SIGABRT
```

The initial run failed before any confirmation. A browser could not start for the first video. I made a cached Chrome headless shell available under the scratch workspace’s `node_modules/.remotion` during the run. The other videos rendered but cover generation still failed. Production and the thumbnails then looked for that browser in different folders. They now make the same choice in `packages/render/src/browser.ts`: `REMOTION_BROWSER_EXECUTABLE`, a cached headless shell in the working folder, one in the render package, then an installed Chrome. To choose the browser yourself, set that variable to its absolute path before launching the CLI.

I set that variable, released the first video to planning and the three already rendered videos to packaging, then ran review on one of them. It reached the operator gate. The final command resumed the same day.

```bash
pnpm studio release 3a3daf27-af9f-46ef-834c-1a23d09d6e24 --to planned
```

Exit 0.

```text
3a3daf27-af9f-46ef-834c-1a23d09d6e24 planned
```

```bash
pnpm studio release 8575393e-3c18-49a8-a41d-60ec9aa2a004 --to rendered
```

Exit 0.

```text
8575393e-3c18-49a8-a41d-60ec9aa2a004 rendered
```

```bash
pnpm studio release 15c487cb-5050-4316-bbe0-b738345f8bc4 --to rendered
```

Exit 0.

```text
15c487cb-5050-4316-bbe0-b738345f8bc4 rendered
```

```bash
pnpm studio release 4627ec38-b250-434c-804e-2b9fb55df848 --to rendered
```

Exit 0.

```text
4627ec38-b250-434c-804e-2b9fb55df848 rendered
```

```bash
pnpm studio review --video 15c487cb-5050-4316-bbe0-b738345f8bc4
```

Exit 1.

```text
HELD — awaiting_approval (needs_human) — The checker offers a waitlist and gives no confirmed appointment.
```

```bash
pnpm studio run-day --brand demo --approve-held
```

Exit 0.

```text
DRY RUN  demo  2026-12-21  research already ran
video                                 title                                                  final state  youtube     instagram  stopped
3a3daf27-af9f-46ef-834c-1a23d09d6e24  India's app store rule: does your Friday build count?  measured     held stale  confirmed  publishing — youtube held (stale)
8575393e-3c18-49a8-a41d-60ec9aa2a004  Hindi dictation and the PIN code that lost a digit     measured     confirmed   confirmed  —
15c487cb-5050-4316-bbe0-b738345f8bc4  Satellite internet at PIN 341001: book it or wait?     measured     held stale  confirmed  publishing — youtube held (stale)
4627ec38-b250-434c-804e-2b9fb55df848  TypeScript's Content Mapper: the underline goes home   measured     held stale  confirmed  publishing — youtube held (stale)
```

The day exited 0 with three stale YouTube holds. Instagram confirmed on all four. `measured` means every confirmed post has a seven-day reading. A held peer can still need attention. Repeating the first item did not duplicate a post.

```bash
pnpm studio run-day --brand demo --approve-held --limit 1
```

Exit 0.

```text
DRY RUN  demo  2026-12-21  research already ran
3a3daf27-af9f-46ef-834c-1a23d09d6e24  research awaiting_operator
video                                 title                                                  final state  youtube     instagram  stopped
3a3daf27-af9f-46ef-834c-1a23d09d6e24  India's app store rule: does your Friday build count?  measured     held stale  confirmed  publishing — youtube held (stale)
Nothing changed.
```

The CLI visits non-rejected ideas in research order. `--limit N` takes the first N, including any already finished. `--day YYYY-MM-DD` selects the research day. Rerunning uses the saved research and current video states. Each topic has a separate clock that jumps to the next slot and measurement. Production itself takes real time.

**Read the table even on exit 0.** A pending decision, sensitive topic, exhausted review loop, unsure reviewer or stale topic alone leaves exit 0. A thrown pipeline error, a final `failed` video or a hold for `stage_failed`, `reviewer_unavailable`, `budget_exceeded` or `publish_unconfirmed` gives exit 1. Invalid options and live mode also fail. A returned `research.stopped` detail is printed but does not by itself set the failure flag in `apps/cli/src/commands/run-day.ts`.

## Work one video at a time

Research reports source tier, origin, new and refreshed counts, duplicates and watched items. Another request on the same day replays the saved result. The following excerpts show the first poll and a replay from a separate exercise.

```bash
pnpm studio research --brand demo
```

Exit 0.

```text
Research for demo, 2026-12-21
  official total  55 read, 0 watched
  licensed total  2 read, 0 watched
Topics the editor-in-chief approved: 4
1. India’s rules for app stores explained
2. Testing Hindi support in open speech models
3. India’s satellite internet launch and network coverage
4. TypeScript’s Content Mapper and the misplaced error underline
Rejected: 6
4 topics are waiting for your approval before anything is made.
```

```bash
pnpm studio research --brand demo --verbose
```

Exit 0.

```text
Research for demo, 2026-12-21
Today's research already ran. This is its result; nothing new was polled or decided.
```

```bash
pnpm studio inbox
```

Exit 0.

```text
3774a0e1-016f-43a2-9858-45a970b7e9c7  TypeScript’s Content Mapper and the misplaced error underline  candidate / awaiting_approval  This is a tooling change viewers can test in one file. Reproduce the diagnostic on a named compiler and plugin build before showing the comparison. Keep the version-specific example for four days.
approve 3774a0e1-016f-43a2-9858-45a970b7e9c7  reject 3774a0e1-016f-43a2-9858-45a970b7e9c7 --reason <text>  release 3774a0e1-016f-43a2-9858-45a970b7e9c7 --to candidate|approved
```

For a routine approval, the first line of a hold gives its ID, topic, previous state, reason and detail. The next line lists permitted actions. An unsure review has its own instructions. Also check open alerts, held destinations and posts moved by quota. Approve a topic to start at `approved`. With no ID, production selects an approved video. Supplying a topic instead creates an operator submission. A normal offline submission needs a matching writer recording.

```bash
pnpm studio approve 3774a0e1-016f-43a2-9858-45a970b7e9c7
```

Exit 0.

```text
3774a0e1-016f-43a2-9858-45a970b7e9c7 approved
```

```bash
pnpm studio produce --brand demo --video 3774a0e1-016f-43a2-9858-45a970b7e9c7
```

Exit 1.

```text
Video 3774a0e1-016f-43a2-9858-45a970b7e9c7
Script written
Scenes planned
Voice and captions ready
Rendering 9:16 scene 1 of 11
Rendering 9:16 scene 1 of 11
Rendering 16:9 scene 1 of 11
Rendered 9:16 and 16:9
Frame check found problems
Scenes planned
Rendering 9:16 scene 1 of 11
Rendering 16:9 scene 1 of 11
Rendered 9:16 and 16:9
Frame check found problems
Scenes planned
Rendering 9:16 scene 1 of 11
Rendering 16:9 scene 1 of 11
Rendered 9:16 and 16:9
Frame check found problems
Took 18 min 31 s
3774a0e1-016f-43a2-9858-45a970b7e9c7 needs_human — Frame check failed after two repairs. S2 9:16 headline breaks a word across lines ("EXPERIMENT / AL"). Use shorter words on this scene or another component.
```

```bash
pnpm studio review --video 3774a0e1-016f-43a2-9858-45a970b7e9c7
```

Exit 1.

```text
HELD — stage_failed (needs_human) — Frame check failed after two repairs. S2 9:16 headline breaks a word across lines ("EXPERIMENT / AL"). Use shorter words on this scene or another component.
```

The manual production exercise above used a separate database. It reproduced the [headline split](troubleshooting.md#rendering). Review reported the existing failure. Review exits 0 only at `reviewed`. A send-back or a final approval request can therefore exit 1. Read the scores in the Today detail panel. Use approve again only when offered. A release returns to an allowed stage and resets the send-back count. Add `--note "<text>"` to say what to change. The agents that redo the work follow it as an instruction. Returning before packaging invalidates clearance. Rejection ends a held video in `failed` and preserves the reason. These examples used a separate storage failure exercise.

```bash
DATABASE_URL= pnpm studio release a9f2a947-7069-424e-914b-b7e8e7b70862 --to planned
```

Exit 0.

```text
a9f2a947-7069-424e-914b-b7e8e7b70862 planned
```

```bash
pnpm studio reject a9f2a947-7069-424e-914b-b7e8e7b70862 --reason 'Retire test video'
```

Exit 0.

```text
a9f2a947-7069-424e-914b-b7e8e7b70862 failed
```

| Hold | Decision |
| --- | --- |
| `awaiting_approval` | Check the brief at candidate or the passing review at packaged. Approve, return or reject. |
| `sensitive_topic` | Assess the topic in any mode. Releasing it into writing counts as your yes. A final sign-off still needs a pass. |
| `operator_correction` | A filmed clip needs different words or another clip. Correct the words with `pnpm studio edit --video <id> --correct <file>`, or reject. |
| `review_exhausted` | Three reworks were used. Correct the problem and obtain a pass or reject. |
| `reviewer_unsure` | Missing evidence, invalid answer or low confidence. Restore evidence or revise and review again. No override. A cited PDF cannot be read. |
| `reviewer_unavailable` | Restore the reviewer. Live publishing needs live agents, with the reviewer on a different model family than the writer. Retry from packaged. |
| `budget_exceeded` | Inspect token and time charges before retrying. |
| `stage_failed` | Read progress and the last event. Fix the cause and retry the indicated stage. |
| `stale_topic` | Reassess freshness before reworking, or reject. |
| `publish_unconfirmed` | Inspect the platform. A visibility retry should check the accepted post again. |

## Scheduled days

The worker syncs active brands at startup. Default start is 07:00 in the brand timezone. Daily production is capped by `dailyVideos`. Held ideas wait for approval before claiming a place. The minute dispatcher picks up decisions. After changing the start time, timezone or pause state, sync again. Status reads the Temporal calendar, including the next UTC occurrence and any difference from the profile. Sync removes paused brands’ schedules. This exercise used a temporary Temporal dev server.

```bash
pnpm studio schedule status
```

Exit 0.

```text
demo  unscheduled  07:00 Asia/Kolkata  next —
```

```bash
pnpm studio schedule sync
```

Exit 0.

```text
demo  07:00 Asia/Kolkata  active  next 2026-12-22T01:30:00.000Z
```

## Pause, autonomy and alerts

```bash
pnpm studio kill-switch on
```

Exit 0.

```text
Kill switch on. Publishing paused.
```

```bash
pnpm studio kill-switch status
```

Exit 0.

```text
Kill switch on. Publishing paused.
```

```bash
pnpm studio kill-switch off
```

Exit 0.

```text
Kill switch off. Publishing enabled.
```

Pausing blocks further sends and the public step of a private YouTube upload. It does not recall public posts or stop research and production. Resuming can let due work proceed immediately.

```bash
pnpm studio autonomy --brand demo --mode approve_flagged
```

Exit 0.

```text
demo approve_flagged
```

New brands use `approve_all` for topic and final sign-off. `approve_flagged` asks for final approval after any review score below four, even after correction. `automatic` skips routine sign-offs. All modes keep the independent review and exceptional holds.

```bash
pnpm studio accounts
```

Exit 0.

```text
No accounts
```

```bash
pnpm studio alerts
```

Exit 0.

```text
No open alerts.
```

```bash
pnpm studio alerts --send
```

Exit 0.

```text
No open alerts.
Telegram is not configured. Nothing sent.
```

When both Telegram settings are present the worker checks on startup and every minute. Manual sending drains eligible unsent alerts. A lost acknowledgement can leave an alert claimed. Check the chat before retrying. Acknowledgement and delivery are separate.

## When a post is held

Read the publication lines after the videos in the inbox. Resolve the specific destination. A paused switch can wake automatically. For `account` and `auth` restore an active account in the same mode and project. The other platform can proceed. For `unknown` look on the channel first. Automatic lookup waits 15 minutes and must not blindly resend. An accepted but unconfirmed post needs verification. An unexplained legacy hold stays held.

Use the platform form only for an eligible held publication. This negative check had no publication to release.

```bash
pnpm studio release a9f2a947-7069-424e-914b-b7e8e7b70862 --platform youtube
```

Exit 1.

```text
Publication is not eligible for release. Check the account, switch and current review.
```

## Reports and results

```bash
pnpm studio results --brand demo
```

Exit 0.

```text
Tech in 24 · dry_run
Title	Platform	Age	Views	Views per hour	Multiple
No confirmed posts.
```

```bash
pnpm studio inbox
```

Exit 0.

```text
3a3daf27-af9f-46ef-834c-1a23d09d6e24  dry_run youtube  stale  Check freshness
15c487cb-5050-4316-bbe0-b738345f8bc4  dry_run youtube  stale  Check freshness
4627ec38-b250-434c-804e-2b9fb55df848  dry_run youtube  stale  Check freshness
```

```bash
pnpm studio report --brand demo
```

Exit 0.

```text
# Tech in 24 · 2026-W52 · DRY RUN
- youtube — 0 posts, 288 views across 1 post (previous week 0 posts)
- instagram — 0 posts, 1152 views across 4 posts (previous week 0 posts)
Saved to .studio/brain/demo/dry_run/reports/2026-W52.md
```

This was before the first simulated release on the computer’s clock. The report then counted views from readings dated after its own time. It has left those out since 29 December. See [the weekly report](troubleshooting.md#weekly-report-leaves-out-later-readings).

```bash
pnpm studio results --brand demo --slots off
```

Exit 0.

```text
Posting time advice off
Tech in 24 · dry_run
Title	Platform	Age	Views	Views per hour	Multiple
No confirmed posts.
```

```bash
pnpm studio results --brand demo --slots on
```

Exit 0.

```text
Posting time advice on
Tech in 24 · dry_run
Title	Platform	Age	Views	Views per hour	Multiple
No confirmed posts.
```

```bash
pnpm studio report --brand demo
```

Exit 0.

```text
# Tech in 24 · 2026-W52 · DRY RUN
Confirmed posts by local publication week. Views and week-over-week median changes use available 24-hour readings.
Saved to .studio/brain/demo/dry_run/reports/2026-W52.md
```

The two slot changes and weekly report used a database before posting. Slot advice is enabled by default. Turning it off restores configured timing for new choices. Results filter by mode and wall time. A simulated day can finish before its first real slot. See [troubleshooting](troubleshooting.md). Views per hour use the difference between observed counts over elapsed time. A multiple compares the latest timely reading with the same platform and checkpoint median for that brand and mode. It needs ten on-time observations and a positive median. A dash means no usable figure.

## Agent tokens and cost

```bash
pnpm studio usage --brand demo
```

Exit 0, on 29 December 2026 after one day of recorded research.

```text
role             calls   input  cached  output   cost
scout               57  68,907      0%   1,795  $0.00
analyst             10  25,226      0%   3,068  $0.00
editor_in_chief      1   5,097      0%     871  $0.00
demo 2026-12-29: $0.00
```

A second table lists the same day by video. Offline token counts are estimates at four characters each, and recordings cost nothing. `--day YYYY-MM-DD` chooses another day.

## Agent providers

Live agents run on provider instances. `pnpm studio providers list` shows them, `add` and `route` set them, and `doctor` checks which CLIs and keys this machine has. Only `test` spends quota.

```bash
pnpm studio providers list
```

Exit 0, on 29 December 2026.

```text
Kinds: anthropic, openai, xai, groq, deepseek, mistral, openrouter, together, fireworks, google, ollama, lmstudio, claude, codex, agy, opencode
No default route. Recordings are the default with AGENT_MODE=fixture.
```

See [the agent runner](how-it-works.md#the-agent-runner) for the rules a route must follow.

## Research collectors

```bash
pnpm studio collectors status
```

Exit 0.

```text
Global switch off | research fixture
instagram | instaloader 4.16.1 | not installed
  demo | off | disabled: logged-out reels require login (HTTP 401) | never run
x | twscrape 0.21.1 | not installed
  demo | off | COLLECTORS_ENABLED is off | never run
linkedin | linkedin_scraper 3.1.4 | not installed
  demo | off | COLLECTORS_ENABLED is off | never run
video | yt-dlp 2026.12.12 | not installed
  demo | off | COLLECTORS_ENABLED is off | never run
```

```bash
pnpm studio collectors test --brand demo
```

Exit 0.

```text
instagram | disabled: logged-out reels require login (HTTP 401)
x | COLLECTORS_ENABLED is off
linkedin | COLLECTORS_ENABLED is off
video | COLLECTORS_ENABLED is off
```

The disabled test reports skipped collectors. Installation and enabling are separate. See [going live](going-live.md) before enabling any source.

## Demonstrations

Three more commands write samples to look at or listen to, and were not run for this guide: `score-demo` renders original scores, `sfx-sheet` writes every sound effect, and `look-sheets` draws every motion part in each film look. `film-proof` renders one film chapter from a fixture with the offline voice.

```bash
pnpm studio review-demo
```

Exit 0.

```text
Planted 90% instead of 50% — BLOCKED — sent back to writer (approved) — facts: The second card and caption say Kestrel cut rates by 90%, but the release page says hosted rates were reduced by 50%, from ₹200 to ₹100 per million tokens. L2: https://kestrel.example/release does not support 90%. Source figures: 50%, 200, 100, 40, 4000, 8000, 80, 8000.
Restored 50% — PASS (reviewed) — Clear explanation of the hosted rate cut.
```

```bash
pnpm studio simulate --days 14
```

Exit 0.

```text
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0
```

```bash
pnpm studio simulate --days 14 --faults
```

Exit 0.

```text
instagram  recovered 4 held posts after account restoration
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0
```

Both simulations printed the same totals again on 29 December 2026.

The simulations use isolated data and fake platforms. The demo world populates the current database with six simulated brands. It defaults to 14 days and rendering. Use bundled media for a faster exercise. Reset removes the world’s dry-run data.

```bash
pnpm studio demo-world --no-render
```

Exit 0.

```text
SIMULATED · dry_run · 6 brands · Tech in 24, System Samjho, Eval Daily, Raasta Radio, Socket Stories, Orbit Desk
Items read by source — hackernews 2464, instagram 1666, reddit 3643, rss 3697, youtube_channel 2202, youtube_chart 3415
Ideas ruled on — 396
Videos — candidate 12, failed 192, measured 90, needs_human 12, published 84, scheduled 12, scripted 6
Posts — instagram 174, youtube 174
Lessons — 72
Elapsed 644.0s
```

```bash
pnpm studio demo-world --reset
```

Exit 0.

```text
Removed the simulated dry_run world.
Elapsed 6.5s
```
