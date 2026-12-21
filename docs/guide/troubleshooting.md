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

## Weekly report counts zero posts but shows views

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

The report mixes clocks. `weeklyReport` in `packages/workflows/src/learning/report.ts` passes the current time to `confirmedPosts` for post counts. The 24-hour `observations` query in `packages/db/src/metrics.ts` has no such cutoff. The report can include simulated views from future posts even when the count is zero. Do not use those totals for a partial simulated week. Compare timestamps and regenerate after the simulated checkpoints have passed on the computer clock.

## Voicing failed with a fake voice

I copied the sample environment and pointed `S3_ENDPOINT` at `http://localhost:19099` with no listener. Credentials and bucket remained set. The default Compose endpoint was running, so this used a separate closed port.

```bash
DATABASE_URL= pnpm studio run-day --brand demo --approve-held
```

Exit 1.

```text
Stopped on a failure: 4
  a9f2a947-7069-424e-914b-b7e8e7b70862  India’s rules for app stores explained  needs_human / stage_failed — production — stage_failed — Voicing the script failed after retries.
  4820fbc4-7b85-446b-b753-28be54f709c7  Testing Hindi support in open speech models  needs_human / stage_failed — production — stage_failed — Voicing the script failed after retries.
  9ad336c3-bb36-4182-8be9-5977598ffead  India’s satellite internet launch and network coverage  needs_human / stage_failed — production — stage_failed — Voicing the script failed after retries.
  ef1c891c-3103-4660-8043-2638d6be54dd  TypeScript’s Content Mapper and the misplaced error underline  needs_human / stage_failed — production — stage_failed — Voicing the script failed after retries.
```

```bash
DATABASE_URL= pnpm studio alerts
```

Exit 0.

```text
No open alerts.
```

```bash
DATABASE_URL= pnpm studio produce --brand demo --video a9f2a947-7069-424e-914b-b7e8e7b70862 --verbose
```

Exit 1.

```text
Video a9f2a947-7069-424e-914b-b7e8e7b70862
Took 4 s
No failed agent runs recorded for a9f2a947-7069-424e-914b-b7e8e7b70862.
a9f2a947-7069-424e-914b-b7e8e7b70862 needs_human — Voicing the script failed after retries.
```

`DATABASE_URL=` selected PGlite. The voice step still uses object storage for cached lines and the track. An unreachable endpoint can raise an aggregate connection error with an empty message. `production/orchestration.ts` appends only the message, and verbose diagnostics query failed agent attempts. The storage call is outside those attempts. See [the error brief](../briefs/e1-error-causes.md).

Restore the same store and check the bucket and credentials. For a **new local rehearsal**, leave the S3 settings unset. Switching stores midway can strand earlier artifacts. Release to the stage the inbox offers after fixing storage. A plain rerun does not release an existing failure.

```bash
DATABASE_URL= pnpm studio run-day --brand demo --approve-held --limit 1
```

Exit 1.

```text
Stopped on a failure: 1
  a9f2a947-7069-424e-914b-b7e8e7b70862  India’s rules for app stores explained  needs_human / stage_failed — production — stage_failed — Voicing the script failed after retries.
```

## No script or evidence

```bash
pnpm studio produce --brand demo --topic "Unrecorded example"
```

Exit 1.

```text
Video 564f6473-267a-44eb-9ead-7f8b98586075
Took 1 s
Offline, a video is only made for a topic with a recorded writer answer. This one has none, so it stopped before any rendering.
564f6473-267a-44eb-9ead-7f8b98586075 needs_human — No script could be written offline for this topic. Record a writer answer for it, or set AGENT_MODE=live with a key.
```

The writer needs a matching recording. A custom topic is not guaranteed to have one. Use the demo’s recorded topics to exercise production. A package built from the script is labelled as a fallback. It still needs a separate review. Missing evidence means a cited page was unavailable. The default reader only has five synthetic pages. An unsure or unavailable reviewer cannot be overruled.

## Rendering

Check FFmpeg and ffprobe on PATH and the browser executable. Production looks for an explicit path, a cached headless shell, then installed Chrome. It does not install a browser for you. For a render failure, inspect the last progress line and event, then release to planned when offered and produce the same ID again. Matching cached scenes are reused.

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

A separate default check stopped in the secrets test on `PROPOSE / D`. That was a frame failure before the scan, so this failure alone says nothing about a secret leak.

The patched renderer handles an out-of-order Chrome network response. I reproduced a different [reported layout failure](../briefs/r7-layout-under-load.md) that split EXPERIMENTAL across lines on a busy host. Retry the same plan under lighter load and inspect the frame. Persistent splits need a shorter headline or a different component. Do not approve a frame that failed inspection.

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
