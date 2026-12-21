Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

Design section 9. Starts after lf1 is on `main`.

## Read

`packages/agents/src/roles/check-frames.ts` (text metrics and the vision check), `packages/render/src/stills.ts`, `render/src/layout/` (how text is measured and wrapped), `render/src/remotion/compositions.tsx` (`StillComposition`), `packages/core/src/craft/`, lf1's `parts/` manifests (`busiestAt`). https://www.remotion.dev/docs/renderer/render-still , https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio , https://www.w3.org/WAI/GL/wiki/Relative_luminance .

## Yours

New `packages/render/src/film-stills.ts` (stills at each scene's busiest and last frame, with the measured boxes of everything drawn), new `render/src/layout/boxes.ts` (parts report their text and shape boxes) and the call to it from `render/src/layout/text.ts`, new `packages/core/src/craft/film.ts` (checks over boxes: overflow, overlap of text boxes, outside the safe area, text below the size floor, contrast against the ground sampled from the still), `packages/agents/src/roles/check-frames.ts` (vision only for stills code could not judge, plus one per chapter), new `packages/core/src/fallback.ts` (`fallbackScene`: a `kinetic_captions` scene over the same lines, marked `fallback`), and their tests. Add rules to `core/src/craft/registry.ts` by adding lines only.

## Build

1. Each part reports its boxes through one helper in `layout/boxes.ts` that the existing text-fitting code calls, so a part does not have to remember to.
2. Stills for every scene of a chapter in one browser session with `renderFrames` where it exists in the pinned Remotion (check the version), else `renderStill` per frame.
3. Checks in code return problem sentences the planner can act on, naming the scene and the box. Size floor: state the number you choose for 16:9 and 9:16 and why.
4. Contrast: sample the ground under each text box from the still's pixels, compute WCAG contrast, fail below 4.5:1 (3:1 for large text).
5. The vision check is called only when a scene has a part with no boxes, or for one sampled still per chapter. Record how many stills it saw.
6. `fallbackScene` and a rule that a film with more than 10% fallback scenes fails.

## Tests

A planted overflow, an overlap, a box outside the safe area and a low-contrast caption each produce one problem naming the scene; a clean chapter produces none; the vision check is not called for a chapter whose scenes all have boxes.

## Report, in addition to the usual

Time to check stills for a 10-scene chapter. How many vision calls a 15-minute film would make under these rules.
