Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once and the machine is busy. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Background: footage mode edits the operator's own filmed clip into a reel (`pnpm studio edit`). Read `docs/guide/footage.md`, the contracts in `packages/core/src/footage.ts`, and the reel kit in `packages/render/src/reel/` (`composition.tsx` dispatches to a look; `minimal.tsx` and `editorial.tsx` are the two looks built so far, `cutaways.tsx` the shared cards, `caption-layer.tsx` and `footage-layer.tsx` the shared layers). The reference for how each look should behave is the operator's kinoedits project at `/Users/apple/Developer/video-studio` (read only; run nothing there; never copy footage, frames, sounds or font files from it): its style code is in `kit/scripts/styles/`, the craft rules in `docs/research/kinoedits-skills-inventory.md`, and finished outputs in `Edited-video/`. The Python is the reference for behaviour; Studio never calls it.

How the lead will judge your work, so do it yourself first: render the operator's own clip through your look and look at the frames. The clip is `/Users/apple/Developer/video-studio/raw/372BF319-684A-43E1-9BF1-0E99DE9A123E.MP4` (English speech, 98 s). Run, outside any sandbox:

```bash
B="$(ls -d /Users/apple/Developer/Next\ Startup/piepline/node_modules/.remotion/chrome-headless-shell/*/mac-arm64/chrome-headless-shell-mac-arm64/chrome-headless-shell | head -1)"
DATABASE_URL= S3_ENDPOINT= STUDIO_EMBEDDED_DIR=.studio/proof-db STUDIO_OBJECT_DIR=.studio/proof-objects WHISPER_MODEL="/Users/apple/Developer/Next Startup/piepline/.studio/models/ggml-large-v3-turbo.bin" REMOTION_BROWSER_EXECUTABLE="$B" pnpm studio edit --brand demo --clip <the clip> --own --language en --look <your look>
```

It ends at `reviewer_unavailable`, which is expected offline. Pull six frames from the rendered reel with FFmpeg into `.studio/proofs/` (git-ignored) and put them side by side with frames from the matching kinoedits output in `Edited-video/` (ffprobe and FFmpeg read it in place; nothing from there is committed). Look at them and say in your report what matches and what does not. Never commit the clip, a frame of it, or its sound.

In `composition.tsx` and `packages/render/src/reel/index.ts`, add only your lines (an import, a `case`, an entry in `IMPLEMENTED_REEL_LOOKS`); other workers add theirs beside yours.


Goal: the first reel made from the operator's own clip works end to end but does not yet look finished. Fix what the lead saw in it, and make the minimal look pass its own craft checks.

## Yours

`packages/render/src/reel/footage-layer.tsx`, `editorial.tsx`, `minimal.tsx`, `caption-layer.tsx`, `cutaways.tsx`; `packages/core/src/meaning/` (the plan builder); `packages/core/src/captions/`; their tests. Not yours: the four new look files other workers are creating (`data.tsx`, `explainer.tsx`, `yellow.tsx`, `collage.tsx`).

## Fix, in this order

1. **The face card has black bars at its sides.** In the editorial look the footage card shows the speaker with black bands left and right: the crop chosen for the card does not have the card's shape. The card must always be filled edge to edge by the framed footage, cropped around the face from the framing track, with no letterbox. Test: render a card whose source is a different shape from the card and assert no column of the card's left and right 4% is black.
2. **Pages with a few small words and an empty page.** Several editorial pages show two or three small muted words and nothing else for over a second. Read how the kit's `editorial.py` sizes and places the sentence and its emphasis; the page must carry the spoken sentence at a size that fills its text box, with the emphasised word set apart, and the footage card placed so the page reads as one composition. Compare with `Edited-video/Reference-Explainer.mp4` and the editorial outputs.
3. **A lone "i" stays lowercase.** "if i told you" must read "if I told you". Fix it in caption text for English words (the romaniser leaves English alone; this is English capitalisation), without changing what was said. Test both the caption and the editorial page.
4. **Minimal plans fail their own craft checks.** On the plan builder's own demo sentences, plans in the minimal look break `picture_change_interval`, `caption_read_time` or `final_card_hold`; the same sentences in editorial pass. Find why in the plan builder (`packages/core/src/meaning/`) and fix it there so a minimal plan passes `checkPlan` and a rendered minimal reel passes `checkRender`. Do not loosen a craft rule.
5. **k3 and k5 disagree on a loud sound.** The plan builder treats an effect as loud from -12 dB; the craft checks treat it as loud above -18 dB unless it is a soft click or tick. Make the plan builder use the craft checks' definition (import it, do not copy it), with a test that any plan it builds passes `sound_loud_spacing`.

Render the operator's clip in both `minimal` and `editorial` as described above, before and after your changes, and put the before and after frames side by side in your report.
