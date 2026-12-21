Read `docs/briefs/common-rules.md` before anything else and follow it.

Goal: the videos Studio makes must look like the work of a good motion designer, not a template. The owner's words: the best, most polished product. Today there are 15 Remotion components and two styles for the demo brand, built to a spec and never judged by eye.

## Read first

- `docs/research/video-styles.md` (twelve styles researched for 2026, which of our components cover each, and the five to build next) and `docs/research/fonts.md` (candidate families with licences, six pairings, and the five to add first). These were written by a research agent; check any licence or fact you rely on.
- `docs/REEL-ANALYSIS.md` section 2B: the reference product's own videos use a black headline band, white heavy text with one coloured emphasis, and highlighted numbers in captions.
- `packages/render/src/remotion/`, `packages/render/src/fonts/`, the brand tokens, and how a scene plan chooses components.

## Yours

`packages/render/src/remotion/`, `packages/render/src/fonts/`, the tokens and style definitions in `packages/render`, the render tests, and the style rows for the demo brand. Not yours: `packages/render/src/driver/` (another worker is fixing it), `packages/workflows`, `packages/agents`, `apps/dashboard`.

## Build

1. **Look first.** Render stills of every existing component in both aspect ratios with the demo brand's tokens, in English and in Hindi, and one whole real video (`DATABASE_URL= pnpm -s studio research --brand demo`, approve one, `produce`; about 90 seconds). Open the stills and frames from the video and judge them: hierarchy, spacing, type, colour, motion, how a number lands, how captions sit, the first two seconds, the ending. Write down what is weak.
2. **Fonts.** Add the families the font research ranks first, only after confirming each licence (SIL OFL or Apache 2.0) at its source, bundled locally with their licence files, Latin and Devanagari weights matched, tabular figures and the rupee sign checked by rendering them. Record source, version and licence in the manifest.
3. **Raise the 15 components** to a standard you would sign: a consistent motion language (shared easing and timing tokens, enter, hold, exit), type that never overflows or orphans a word in either aspect ratio or either script, numbers that count up and land on the beat of the voice, charts that draw in a readable order, captions with word-level highlight that never cover the subject, safe areas for Shorts and Reels interface chrome.
4. **Build the five styles the research ranks first** as complete styles: each with its tokens, component variants, pacing rules, an opening two seconds, an ending, and a cover or thumbnail layout, and each visibly different from the others so two brands never look alike (rule 3). Add the new components or variants they need, in the order the research gives.
5. **A preview per style** rendered from our own demo content (no third-party footage, audio or wording), in 9:16 and 16:9, English and Hindi, stored where the dashboard's Styles screen reads previews.
6. **Checks in code**: a test per component and style that renders stills at the worst cases (longest headline, largest number, longest Hindi conjunct-heavy line, narrowest aspect) and asserts no text leaves the safe area or overlaps, behind `pnpm test:render`.

## Proof

For every style, save stills of each scene type and six frames across a rendered preview under `packages/render/docs/styles/<style>/`. Open them and judge them the way a design director would. Fix and render again until each is right. Say which ones you are still not satisfied with and why.

Then `pnpm check` and `pnpm test:render`.
