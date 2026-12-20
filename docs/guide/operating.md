# Operating Studio

Every task we do by hand, step by step, with the CLI command and the dashboard equivalent.
When something is held, start with `pnpm studio inbox`: it lists every hold, its reason and exactly which decisions are allowed.

All commands run from the repo root. With no `.env` they use the embedded database in `.studio/pglite`; if a `.env` points at Postgres and you want the embedded one, prefix `DATABASE_URL=`. Do not run the CLI while the dashboard is running on the embedded database (see [troubleshooting](troubleshooting.md#cli-and-dashboard-disagree)).

## The daily loop

1. **Research.** `pnpm studio research --brand demo`. Prints sources read, approved topics with briefs, rejected topics with reasons. Takes about 2 s offline. A second run the same day prints "Today's research already ran. This is its result; nothing new was polled or decided." `--day YYYY-MM-DD` runs another day; `--json` prints the result as JSON.
2. **Decide topics.** `pnpm studio inbox`. On `approve_all`, each approved topic is held `candidate / awaiting_approval`. Approve with `pnpm studio approve <id>` (prints `<id> approved`) or reject with `pnpm studio reject <id> --reason "<why>"` (prints `<id> failed`).
3. **Make the video.** `pnpm studio produce --brand demo --video <id>`. Without `--video` it takes the next approved video. `--topic "<text>"` makes a video from our own topic instead of a researched one (we have not run this). Prints each stage and the two MP4 paths.
4. **Review.** `pnpm studio review --video <id>`. Prints `PASS`, `BLOCKED — sent back to <state>` or `HELD — <reason>`, with the detail. Exit code 0 only on `reviewed`.
5. **Sign off.** On `approve_all` a passing video is held `packaged / awaiting_approval`. Read the scores on the dashboard Controller, then `pnpm studio approve <id>`.
6. **Publish.** In dry run, `pnpm studio run-day --brand demo --approve-held` takes every approved topic through all of the above, a dry-run post and the measurements in one go. With Postgres and `pnpm worker` running, the worker picks up every `reviewed` video within a minute and publishes it.
7. **Report.** `pnpm studio report --brand demo` prints the week's report and saves it under `brain/demo/dry_run/reports/` (dry run) or `brain/demo/reports/` (live).

Today steps 4 to 7 stop at packaging for every real topic: `HELD — stage_failed (needs_human) — Unable to build a valid package.` See [troubleshooting](troubleshooting.md#unable-to-build-a-valid-package).

Without `--approve-held`, `run-day` stops at each gate and tells you what to run:

```text
DRY RUN  demo  2026-12-21  research complete
ffbb708f-…  research awaiting_operator
ffbb708f-…  pnpm studio approve ffbb708f-f69f-43c7-a318-595c8fdd0078
…
video        title                                   final state  youtube  instagram  stopped
ffbb708f-…   India’s rules for app stores explained  needs_human  —        —          research — awaiting_approval — Lead tonight with …
```

With `--approve-held --limit 1` (6 min 36 s on our machine):

```text
DRY RUN  demo  2026-12-21  research already ran
ffbb708f-…  research awaiting_operator
ffbb708f-…  operator sign-off recorded — approved
ffbb708f-…  production
ffbb708f-…  packaging
video        title                                   final state  youtube  instagram  stopped
ffbb708f-…   India’s rules for app stores explained  needs_human  —        —          packaging — stage_failed — Unable to build a valid package.
```

## Reading the inbox

Each held video takes two lines: id, topic, `<held_from> / <hold_reason>`, the detail; then the commands allowed for it.

```text
7878d429-…  India’s satellite internet launch and network coverage  rendered / stage_failed  Unable to build a valid package.
reject 7878d429-… --reason <text>  release 7878d429-… --to candidate|approved|scripted|planned|rendered
```

No `approve` on the second line means approval is not allowed for this hold. After the videos come held publications, one line each: video id, mode and platform, reason, and a hint (for example `paused  kill-switch off`, `auth  Reconnect account`, `unknown  Inspect channel before any retry`). An empty inbox prints `Inbox empty`.

## The three decisions

- **approve `<id>`**: only after a topic hold (moves to `approved`) or after a stored review of the current package (moves to `reviewed`, recording our sign-off as a review by `operator`). Anything else prints `Release unavailable. Check the current review and inbox targets.`
- **release `<id>` --to `<state>`**: puts the video back in an active state. The state it was held at reruns that stage; an earlier state redoes everything from there. Releasing resets the send-back count to 0. Releasing before `packaged` voids any review. A release cancels the video's held publications that were never sent (one with an unknown upload outcome is kept).
- **reject `<id>` --reason `<text>`**: ends it in `failed` with the reason. A reason is required (`Supply --reason`). Only works on held videos (`Video is not in needs_human`).

On the dashboard the same three appear on each held card: **Approve topic** or **Approve video**, **Retry <stage>** or **Return to <stage>**, **Reject…** with a reason. They call the same function (`decideVideo` in `packages/workflows/src/publishing/operator.ts`).

## Hold reasons

| Reason | Held from | Means | Approve? | What to do |
| --- | --- | --- | --- | --- |
| `awaiting_approval` | `candidate` | Topic gate on `approve_all` | Yes, to `approved` | Read the angle and brief; approve or reject |
| `awaiting_approval` | `packaged` | Review passed; brand wants our sign-off (`approve_all`, or `approve_flagged` and the video had a score under 4) | Yes, to `reviewed` | Read the scores on Controller; approve, send back or reject |
| `sensitive_topic` | `candidate`, `approved` or `packaged` | Deaths, communal issues, elections, health or money advice, allegations about real people. Every autonomy mode. | At `candidate` yes; at `packaged` yes if a review is on file | Decide editorially. The keyword check is jumpy on purpose. |
| `review_exhausted` | `packaged` | Sent back 3 times and still scores under 4 | Yes | Read why; usually reject or release to the stage at fault |
| `reviewer_unsure` | `packaged` | The reviewer was not confident, its output was invalid, or a cited page could not be read | Only if a review was stored (not for "Missing evidence for <url>") | Read the scores; approve, release to `packaged` for a fresh review, or send back |
| `reviewer_unavailable` | `packaged` | The reviewer could not be reached, or live publishing with recorded agents | **Never** (rule 5) | Fix the reviewer, then `release --to packaged` to review again |
| `budget_exceeded` | Any active state | Agent tokens or time for this video ran out; the video is flagged | No | Look at `agent_runs` for the role that spent it; release to the held-from state to try again, or reject |
| `stale_topic` | `scheduled` | The freshness deadline passed before the slot | No | Usually reject. Releasing to `scheduled` needs a review on file. |
| `publish_unconfirmed` | `scheduled` | Uploaded but not confirmed public after 15 minutes | No; release to `scheduled` if a review is on file | Check the channel by hand. Releasing to `scheduled` only re-checks visibility; it never uploads again. |
| `stage_failed` | Any active state | A stage failed after its retries, or the frame check failed twice | Only at `candidate` | Read the detail; fix the cause; `release --to <held_from>` to rerun that stage |

Releasing is limited to the held-from state and earlier ones, plus `approved` from a topic hold and `reviewed` or `scheduled` only when a review of the current package and renders is on file. The inbox prints exactly the allowed list.

## Kill switch

Stops every upload for every brand. Use it first when anything looks wrong.

```text
$ pnpm studio kill-switch on
Kill switch on. Publishing paused.
$ pnpm studio kill-switch status
Kill switch on. Publishing paused.
$ pnpm studio kill-switch off
Kill switch off. Publishing enabled.
```

Dashboard: **Pause all publishing** in the header of every screen; while paused a banner says "Publishing paused for all brands" and the button reads **Resume publishing**.

What it does: publications that come due are held with reason `paused` and go out by themselves when the switch is turned off (still subject to the freshness check). It does not stop research or production. It cannot recall a YouTube upload already accepted as private with a future `publishAt`; delete that one in YouTube Studio. If the flag row is missing or unreadable, publishing counts as paused.

## Autonomy modes

```text
$ pnpm studio autonomy --brand demo --mode approve_flagged
demo approve_flagged
```

| Mode | Topic gate | Final video gate |
| --- | --- | --- |
| `approve_all` (new brands start here) | Every topic | Every video that passed review |
| `approve_flagged` | None | Only videos with any score under 4 on any attempt |
| `automatic` | None | None |

In every mode, sensitive topics, exhausted review loops and an unavailable or unsure reviewer still come to us. Dashboard: Controller, the autonomy select per brand, **Save**. Errors: an unknown brand prints `Unknown brand`; a bad mode prints `Specify --brand and --mode approve_all, approve_flagged or automatic`. Both exit 1.

## When a post is held

`pnpm studio inbox` lists it after the videos, with a hint. The dashboard shows it in Today's "Needs you" lane as `<platform> · held` with the reason. By reason:

- `paused`: the kill switch is on. Turn it off.
- `auth`: the account lost authorisation and was paused. Reconnect it (below). The other platform carries on.
- `account`: the account is paused, disconnected or in the other mode. Check `pnpm studio accounts`.
- `unknown`: an upload timed out and the search of the channel was inconclusive. Look at the channel by hand before doing anything; never force a second upload.
- `quota`: no quota left; it was moved to the next slot. Shown in the inbox as `scheduled  quota or rate limit  <slot time>`. Nothing to do unless it keeps happening.
- `stale`: past its freshness deadline. Usually reject the video.
- `review`: the package or render changed after review. Run the review again.
- `preflight`: the file failed the platform's format checks. Look at the render.
- `unconfirmed`: see `publish_unconfirmed` above.

## When an account is paused

An account is paused by an auth error on upload, by the 6-hourly health check (token expired, token 60 or more days old, missing permissions, quota), or by us. Each raises an alert, shown on Today and Controller under "Open alerts".

```text
$ pnpm studio accounts
No accounts
```

That is what a fresh database shows: accounts are created by the scheduler when a video is first booked, or by **Connect fake** on the dashboard. A line looks like `<brand> <platform> <mode>  <status> <reason>  token age <n>d  quota remaining <n>  last health check <time>`.

To fix it:

- **Dry run**: Accounts screen, **Resume fake**. It only resumes accounts paused by us.
- **Live**: Accounts screen, **Reconnect via Google** or **Reconnect via Instagram**. See [going-live.md](going-live.md).

There is no CLI command to pause, resume or connect an account. To pause one, use **Pause** on the Accounts screen.

## When a render fails

Symptom: `produce` prints `<id> needs_human — Rendering failed after retries. Error: …` and the inbox shows `planned / stage_failed`.

1. Read the error. `Visited "http://localhost:<port>/index.html" but got no response` is the Remotion bundle server not answering in time; we saw it when other renders were running on the same machine. `timed out after 180000 ms` is the per-step limit.
2. Free the machine if it is busy, then `pnpm studio release <id> --to planned` and `pnpm studio produce --brand demo --video <id>`.
3. Finished scenes are reused from `.studio/scenes/`. Our retry skipped 34 finished scenes and took 2 min 25 s.
4. If it fails the same way twice, run with `--verbose` and see [troubleshooting](troubleshooting.md#render-failed-after-retries).

## Other errors you will see

| Input | Output (exit 1) |
| --- | --- |
| `research --brand nope` | `there is no brand called "nope"` |
| `approve 00000000-0000-4000-8000-000000000000` | `video 00000000-0000-4000-8000-000000000000 does not exist` |
| `approve abc` | `Supply one video UUID` |
| `produce` on a held video | `Cannot produce a video in needs_human` |
| `review` on a failed video | `No review (failed) — <reason>` |
| `run-day` with `PUBLISH_MODE=live` | `run-day refuses PUBLISH_MODE=live` |
| An unknown command | `Unknown command "<name>".` and the usage text |

## Simulating publishing

```text
$ pnpm studio simulate --days 14
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 14  held 0  missed 0  doubled 0
$ pnpm studio simulate --days 14 --faults
youtube  expected 14  posted 14  held 0  missed 0  doubled 0
instagram  expected 14  posted 10  held 4  missed 0  doubled 0
```

About 4 s. It runs on a throwaway in-memory database with one synthetic reviewed video per day and the real publisher timer loop on a manual clock. It does not use our database or our videos. `--faults` injects a YouTube timeout that succeeded, an Instagram timeout that did not, a YouTube quota error, an Instagram auth error, and a two-day kill switch; the 4 Instagram holds are the expected result. Exit 1 if anything is missed or doubled.
