# TypeScript demo frame check, 21 December 2026

The original video was `35188865-7fce-47d1-a21f-9f4486a20ded`. Its saved
`production:check:0:9:16` passed S2. The first finding was **S3, 16:9,
Cannot decode frame**. That aspect took 10,409 ms in `agent_runs`, against
406 ms on the successful rerun. FFmpeg had a 10,000 ms timeout. The old
check discarded the process error, so the exact exit reason is unavailable.

The landscape S3 PNGs from revision zero and the successful rerun were
byte-identical. The portrait S2 PNGs also matched. Both used the recorded
`source_card` from fixture `402a0effd24edd8e5380`.

## Reproduction

1. Feed the original S3 PNG to the offline check. A normal decode passed.
   With a PATH wrapper sleeping 11 seconds before executing FFmpeg for the
   PAM decode, the same file returned `Cannot decode frame`. The regression
   in `packages/agents/test/production-roles.test.ts` injects the timeout
   result directly, then decodes a real image. Two timeouts must throw.
2. Run `pnpm test:render`. The case in `test/layout-load.render.ts` delays
   font responses by 600 ms in fresh browser pages. It compares Node lines,
   browser lines and boxes, Chrome's actual custom fonts and decoded H.264
   frames for the recorded and replacement headlines. Before the fix both
   speeds split the replacement at `experiment / al`. The original stayed
   whole. Removing the bundled display face must stop the render.

## Why both repairs failed

The first repair was told about S3 only. Problems change the recording key,
so both repairs used `offlinePlan` in `packages/agents/src/roles/plan-scenes.ts`.
It rebuilds every scene. Both chose the same S2 headline, shortened by
character count. The second prompt included `EXPERIMENT / AL`, but the
offline algorithm uses the scene ID and rotates options without checking
word widths. A planner change should preserve unaffected scenes and exclude
the failed choice when selecting a replacement.

At 132 px, the measured word was 867.34 px wide in an 863 px column. The
old fitter accepted six lines even with a split, then balancing moved the
split by one letter. At 125 px the word occupies 821.34 px and stays whole.
The minimum size and the check for genuine splits still apply.

## Production verification

On the approved demo topic in this worktree, I ran
`pnpm studio produce --brand demo --video fb9e1a63-d779-4296-883e-9266f2849327`
with two local injections. A Node preload delayed HTTP responses for Inter
Latin 700 and Bricolage Grotesque Latin 800 by 600 ms (308 requests).
A PATH wrapper buffered each FFmpeg PAM input and slept 11 seconds on
call 14 only (11 portrait scenes followed by three landscape scenes).

Calls 14 and 15 received the same PNG as the lead's S3, with SHA-1
`a28a441ecaee24a02fda5030e6497901a71a9a7b`. The check made 23 calls for
22 stills. Production stayed on revision zero and printed:

```text
Rendered 9:16 and 16:9
Frame check passed
```

The command took 3 min 33 s. I compared each output with the lead's
successful rerun under `production/67/0`. All 22 PNGs matched byte for byte.
For each aspect, all 1,739 decoded video frames matched using
`ffmpeg -v error -i video.mp4 -map 0:v -f framemd5 -`. Audio was excluded.
