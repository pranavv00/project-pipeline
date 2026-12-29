# Troubleshooting

## Measured but no confirmed posts

The day rehearsal runs each topic on its own `ManualClock`. It jumps past the slot and the last measurement. The results command opens a new runtime with the computer’s clock. In `packages/db/src/results.ts`, `postResults` selects the same brand and mode, `status='confirmed'` and `published_at <= $3`. The third parameter is the time of the query. Later metric captures are also excluded.

A confirmation in the simulated future can therefore be absent from the current report. Compare the timestamps below. Check the day table and inbox before considering another send. Do not republish to fill the report.

I ran this diagnostic in a scratch copy with an empty `sample` directory. Eight confirmed timestamps ranged from 21 December at 13:00 UTC to 24 December at 15:30 UTC. At 01:00 UTC on the 21st none qualified. On 1 January all eight did. This is the query’s time filter. No post was lost.

```bash
node --import tsx --input-type=module -e '
import {setup} from "./packages/workflows/src/pipeline/fixture.ts";
import {runDay} from "./apps/cli/src/commands/run-day.ts";
import {resultsCommand} from "./apps/cli/src/commands/results.ts";
const {rt,clock,options}=await setup("sample",[],false,true);
const ctx={rt,args:[],values:{brand:"demo","approve-held":true},out:console.log,fail:console.error};
try {
  console.log("Day exit",await runDay(ctx,options));
  console.table((await rt.db.query("SELECT status, count(*), min(published_at), max(published_at) FROM publications GROUP BY status")).rows);
  for(const t of ["2026-12-21T01:00:00Z","2027-01-01T00:00:00Z"]){
    clock.set(t);
    console.log(t);
    await resultsCommand.run(ctx);
  }
} finally {await rt.db.close()}
'
```

Exit 0. This diagnostic used the test fixture’s encoded clips in place of browser renders. The two calls read the same database.

```text
video                                 title                                                  final state  youtube    instagram  stopped
c698a2f2-5c2c-4413-93ee-ca6be056dc74  India's app store rule: does your Friday build count?  measured     confirmed  confirmed  —
5b03b3b2-ab7b-4896-bb19-9337ca604a12  Hindi dictation and the PIN code that lost a digit     measured     confirmed  confirmed  —
525febcc-baf6-43b2-b6b6-f1a2939113e4  Satellite internet at PIN 341001: book it or wait?     measured     confirmed  confirmed  —
49d1a522-ff3a-4f1c-afe4-ebecd18b491d  TypeScript's Content Mapper: the underline goes home   measured     confirmed  confirmed  —
Day exit 0
┌─────────┬─────────────┬───────┬──────────────────────────┬──────────────────────────┐
│ (index) │ status      │ count │ min                      │ max                      │
├─────────┼─────────────┼───────┼──────────────────────────┼──────────────────────────┤
│ 0       │ 'confirmed' │ 8     │ 2026-12-21T13:00:00.000Z │ 2026-12-24T15:30:00.000Z │
└─────────┴─────────────┴───────┴──────────────────────────┴──────────────────────────┘
2026-12-21T01:00:00Z
Tech in 24 · dry_run
Title	Platform	Age	Views	Views per hour	Multiple
No confirmed posts.
2027-01-01T00:00:00Z
Tech in 24 · dry_run
Title	Platform	Age	Views	Views per hour	Multiple
TypeScript's Content Mapper: the underline goes home	instagram	176.5h	2016	12.00	—
TypeScript's Content Mapper: the underline goes home	youtube	179.0h	2016	12.00	—
Satellite internet at PIN 341001: book it or wait?	instagram	200.5h	2016	12.00	—
Satellite internet at PIN 341001: book it or wait?	youtube	203.0h	2016	12.00	—
Hindi dictation and the PIN code that lost a digit	instagram	224.5h	2016	12.00	—
Hindi dictation and the PIN code that lost a digit	youtube	227.0h	2016	12.00	—
India's app store rule: does your Friday build count?	instagram	248.5h	2016	12.00	—
India's app store rule: does your Friday build count?	youtube	251.0h	2016	12.00	—
```

## Weekly report leaves out later readings

A day rehearsal confirms posts and takes readings in the simulated future. `weeklyReport` in `packages/workflows/src/learning/report.ts` counts only the posts and the readings dated up to the computer’s clock. A partial simulated week can therefore show zero posts and no views, even after the day table says `measured`.

```bash
pnpm studio report --brand demo
```

Exit 0, on 29 December 2026 before any post.

```text
# Tech in 24 · 2026-W53 · DRY RUN
- youtube — 0 posts, views unavailable (previous week 0 posts)
- instagram — 0 posts, views unavailable (previous week 0 posts)
Saved to .studio/brain/demo/dry_run/reports/2026-W53.md
```

Compare timestamps and regenerate after the simulated checkpoints have passed on the computer clock. Reports written before 29 December 2026 could count views from posts that the same report left out. Do not use the totals of a partial simulated week from those reports.

## A service cannot be reached

I pointed `S3_ENDPOINT` at `http://localhost:19099` with no listener, and left `DATABASE_URL` unset.

```bash
S3_ENDPOINT=http://localhost:19099 S3_ACCESS_KEY_ID=x S3_SECRET_ACCESS_KEY=y pnpm studio run-day --brand demo --approve-held
```

Exit 1, on 29 December 2026.

```text
Mixed setup: embedded database with remote object store (S3_ENDPOINT).
Cannot reach object store at localhost:19099. Run pnpm stack:up or unset S3_ENDPOINT to use the local folder. AggregateError (ECONNREFUSED) — connect ECONNREFUSED ::1:19099 — connect ECONNREFUSED 127.0.0.1:19099
```

```bash
S3_ENDPOINT=http://localhost:19099 S3_ACCESS_KEY_ID=x S3_SECRET_ACCESS_KEY=y pnpm studio alerts
```

Exit 0.

```text
11e3d436-74e3-49ca-a240-76f670659c36  [critical] service_unreachable — 2026-12-29 — Cannot reach object store at localhost:19099. Run pnpm stack:up or unset S3_ENDPOINT to use the local folder. …
```

`run-day`, `produce`, `review`, `edit` and `demo-world` check the object store before they change anything. The voice step needs it for cached lines and the track, even with the fake voice. When storage or the database fails later, the video is held as `stage_failed` and its detail names the service.

Restore the same store and check the bucket and credentials. For a **new local rehearsal**, leave the S3 settings unset. Switching stores midway can strand earlier artifacts. Release to the stage the inbox offers after fixing storage. A plain rerun does not release an existing failure.

## No script or evidence

```bash
pnpm studio produce --brand demo --topic "Unrecorded example"
```

Exit 1.

```text
Video 564f6473-267a-44eb-9ead-7f8b98586075
Took 1 s
Offline, a video is only made for a topic with a recorded writer answer. This one has none, so it stopped before any rendering.
564f6473-267a-44eb-9ead-7f8b98586075 needs_human — No script could be written offline for this topic. Record a writer answer for it, or set AGENT_MODE=live with a key. — writer agent unavailable: no recording at …
```

The writer needs a matching recording. A custom topic is not guaranteed to have one. Use the demo’s recorded topics to exercise production. A package built from the script is labelled as a fallback. It still needs a separate review. Missing evidence means a cited page was unavailable. With recorded agents, review has only five recorded pages. With live agents it reads the cited page from the web, but not a PDF. An unsure or unavailable reviewer cannot be overruled.

## Rendering

Check FFmpeg and ffprobe on PATH and the browser executable. Production and thumbnails look for an explicit path, a cached headless shell, then installed Chrome. It does not install a browser for you. For a render failure, inspect the last progress line and event, then release to planned when offered and produce the same ID again. Releasing to planned draws every scene again. An automatic retry of the same attempt reuses the scenes it finished.

Both initial files existed even though the video failed the frame check. These are the actual stream readings from the TypeScript exercise.

```bash
ffprobe -v error -show_entries stream=codec_name,width,height,duration -of csv .studio/objects/videos/3774a0e1-016f-43a2-9858-45a970b7e9c7/production/0/9x16/video.mp4
```

Exit 0.

```text
stream,h264,1080,1920,57.966667
stream,aac,58.026667
```

```bash
ffprobe -v error -show_entries stream=codec_name,width,height,duration -of csv .studio/objects/videos/3774a0e1-016f-43a2-9858-45a970b7e9c7/production/0/16x9/video.mp4
```

Exit 0.

```text
stream,h264,1920,1080,57.966667
stream,aac,58.026667
```

On 21 December a separate default check stopped in the secrets test on `PROPOSE / D`. That was a frame failure before the scan, so this failure alone says nothing about a secret leak.

The patched renderer handles an out-of-order Chrome network response. A different [layout failure](../briefs/r7-layout-under-load.md) split EXPERIMENTAL across lines. It came from fitting the headline, and headlines now keep words whole. A slow frame decode is tried a second time before it fails the check. See [the fix report](../reports/r7-layout-under-load.md). Persistent splits in another component need a shorter headline or a different component. Do not approve a frame that failed inspection.

## Embedded database busy

```bash
pnpm studio kill-switch on
```

Exit 1.

```text
Embedded database /private/tmp/manual.sDRu/web/.studio/pglite is open in next-dist-bin-next (PID 2580). Stop it or point both processes at Postgres with DATABASE_URL.
```

Stop the owning process first. Do not delete an active lock. A dead owner can be reclaimed. For parallel access use Postgres and set the dashboard passphrase.

## Help and ports

```bash
pnpm studio produce --help
```

Exit 1.

```text
Unknown option '--help'. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- "--help"
```

`apps/cli/src/main.ts` recognizes help only in the first argument. The subcommand parser accepts its own flags and `--verbose`. Use [top-level help](../../README.md#every-pnpm-studio-command). The error’s positional-argument suggestion will not display help.

```bash
pnpm --filter @studio/dashboard dev -- -p 3100
```

Exit 1.

```text
Invalid project directory provided, no such directory: /private/tmp/manual.sDRu/dash/apps/dashboard/-p
```

The extra separator reaches Next.js, which treats the port option as a directory. The dashboard README now uses the direct port flag. See [dashboard startup](dashboard.md#start-and-sign-in).

## Configuration and publishing

```bash
PUBLISH_MODE=" live" pnpm studio kill-switch status
```

Exit 1.

```text
[
  {
    "code": "invalid_value",
    "values": [
      "dry_run",
      "live"
    ],
    "path": [
      "PUBLISH_MODE"
    ],
    "message": "Invalid option: expected one of \"dry_run\"|\"live\""
  }
]
```

Use exact mode values. For a sign-in refusal check the listener, database, passphrase length, host and request origin. For a missing heartbeat check the worker, namespace and mode. For an authorization hold check project, account, scopes and key history before reconnecting. A private YouTube upload needs the worker at the slot. See [held posts](operating.md#when-a-post-is-held) before touching an uncertain send.
