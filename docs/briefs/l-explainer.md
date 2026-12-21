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


Goal: footage mode has two looks. Build the `explainer` look from the kinoedits project, so the operator can choose it with `--look explainer`.

## Read

`/Users/apple/Developer/video-studio/kit/scripts/styles/explainer.py` in full: it is the reference for what this look draws, when, and how it moves. The `reel-explainer-split` skill and the shared rules in `docs/research/kinoedits-skills-inventory.md`, section 2 (the row and paragraph for this look) and section 3. In Studio, `minimal.tsx` and `editorial.tsx` as the pattern for a look, `cutaways.tsx` for the shared cards, the icon set in `packages/render/src/remotion/icons/`, and `LOOKS.explainer` in `packages/core/src/footage.ts` for what this look requires and its caption rules.

## Yours

A new `packages/render/src/reel/explainer.tsx` (split it into a folder `explainer/` if it passes 400 lines), its tests under `packages/render/test/reel/`, and your lines in `composition.tsx` and the reel `index.ts`. If the plan lacks something this look needs to draw (a field, a graphic kind), do not change `footage.ts`: draw what the plan has, and list in your report exactly what is missing and what the kit uses it for.

## Build

1. The look as a React component with the same props as `MinimalReel` and `EditorialReel`, drawn only from the plan: it decides nothing the plan does not say, and the same plan always renders the same frames.
2. Its background, type, colours, motion and caption treatment as the kit draws them, from the kit's code, with the numbers. Use the fonts Studio already bundles and name every substitution. Use the shared cards from `cutaways.tsx` and the shared icons; add a card kind only inside your file.
3. Motion means something: something on screen changes at least every 400 ms while words are spoken, so the frozen-picture check passes, and a counter never shows a number mid-count on a frame taken for a cover.
4. Unit tests that render key frames to markup and check what is on screen for a stat beat, a list beat, a question beat and the final card; and a render test behind `pnpm test:render` that renders a short synthetic plan in this look and passes `checkRender`.

## Finishing

Render the operator's clip with `--look explainer` as described above, put six of its frames beside frames from the kit's matching output, and judge them honestly in your report. `pnpm check` and the render test must pass.
