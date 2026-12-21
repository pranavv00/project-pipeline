Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

This unit is the spine: it lands the contracts every other `lf` unit builds on, and proves them end to end on one short chapter before the library grows. Design sections: 1, 2, 3, 4, 8, and "What changes in existing contracts".

## Read

`docs/research/documentary-prompt-example.md`. `packages/core/src/script.ts`, `scene.ts`, `components.ts`, `media.ts` (`TimedScene`, `RenderInput`, `timeScenes`, `DesignTokens`), `brand.ts` (`StyleSpec`). `packages/render/src/remotion/` (`scene.tsx`, `compositions.tsx`, `motion.ts`, `ui.tsx`, `components/`), `render/src/layout/`, `render/src/driver/` (the checkpoint and why scenes render one at a time). `packages/media/src/sfx/` (cues, sounds, the mixer and its measured limits). Remotion's https://www.remotion.dev/docs/flickering and https://www.remotion.dev/docs/renderer/render-media .

## Yours

- `packages/core/src/`: new `film.ts` (`Chapter`, `ChapterKind`, `Mood`, `validateFilm`, `filmPlan` which derives chapters with their timed scenes and cues), new `look-pack.ts` (`LookPack`, `LookPackId`, `ScoreStyleId` with the ids in design section 7, `DesignTokensPatch`, `applyLookPack`), new `cues.ts` (the cue vocabulary listed in design section 8, `Cue`, `CueAt`), new `parts/` (one file per part with its props schema and manifest, and `parts/index.ts` assembling `COMPONENT_PROPS`, `PARTS`), `script.ts` (optional `chapters`, `ScriptLine.chapterId`, `quotes`, `ScriptSource.passages`: the schemas only; checking them is lf10), `scene.ts` (`Anchor`, `Scene.anchors`, `Scene.seed`, schemas moved out to `parts/`), `components.ts`, `media.ts` (`TimedScene.actions` and `seed`, `RenderInput.chapterId` and `texture`, `VoiceTrack.timing` with default `"model"`, anchors resolved in `timeScenes`), `brand.ts` (`StyleSpec.lookPacks`, `format: "film"`). Their tests.
- `packages/render/src/`: components `chapter-title.tsx`, `name-card.tsx`, `typewriter-page.tsx`; new `looks/` with `texture.tsx` (the texture layer: tile image moved by a seeded offset per frame, dust and scratches as seeded SVG strokes, vignette), `packs/engraving.ts`, `registry.ts`; the texture layer added to `remotion/compositions.tsx`; a texture recipe script `looks/make-textures.ts` that writes the `engraving` tiles with FFmpeg into `packages/render/public/textures/`, deterministic, committed with its output; new `driver/film.ts` that renders a film's chapters one after another through the existing checkpoint and joins them.
- `packages/media/src/sfx/film.ts`: places a film's cues with the existing mixer, mapping each cue name to an existing synthesised sound through a default table.
- `apps/cli/src/commands/film-proof.ts` and a fixture `packages/render/fixtures/film/chapter-1.json` (a script of about 60 seconds for chapter 1 of the example, "The Dream of Reckoning", with chapters, quotes and sources filled; facts from the primary sources the example cites, each with its URL).
- The one caller of `COMPONENT_NOTES` in `packages/agents/src/roles/plan-scenes.ts`: change its import to `PARTS[id].note` and delete `COMPONENT_NOTES`. Touch nothing else in that file.

Not yours: everything under `packages/media/src/voice/`, `media/src/music/`, `media/src/sfx/sounds.ts`, the writer and reviewer roles, `packages/workflows`.

## Build

1. Contracts first, with tests, so the other units can start from them. Every existing script, plan and render input in the repo's fixtures and tests must still parse unchanged.
2. Move the 19 schemas to `core/src/parts/<id>.ts` with no change in behaviour, and add a manifest per part (`kind`, `note`, `actions`, `cues`, `busiestAt`, `minMs`). A registry test fails naming any id that lacks a schema, a manifest or a view.
3. `validateFilm` with the rules in design section 2, and per-chapter composition rules from section 3, as problem sentences the planner can act on, like `validateScenePlan`.
4. Anchors: `timeScenes` resolves each anchor to its word's start from the voice's word timings, and refuses an anchor whose word the line does not say.
5. The three parts, drawn for 16:9 and 9:16, text measured with the existing layout code, seeded variation as section 3 describes. `name_card` draws initials in a medallion and never a face. `chapter_title` draws the number, title, years and a timeline ruler whose marker slides to the chapter's years.
6. The `engraving` look pack and its texture layer. Measure the cost per frame of the texture layer with and without it on this machine and report it.
7. `pnpm studio film-proof --fixture <path>` voices the fixture with the offline voice (`say` if present, else `fake`), times it, renders the chapter (title card plus at least five scenes, using the three new parts and existing ones), places cues with sounds, mixes, and writes the MP4, one still per scene and the cue list to `.studio/proofs/film-proof/`.

## Tests

Behaviour: a script without chapters parses and plans exactly as before; an anchor resolves to the right word time and an anchor on an absent word is refused; `validateFilm` refuses a chapter out of order, an unknown look pack and years outside the ruler; each new part renders a still in both aspects with no text overflow (behind `pnpm test:render`); the same seed gives the same frame and another seed a different one; cues for a `typewriter_page` follow its typing.

## Report, in addition to the usual

Seconds per rendered frame for the proof chapter, with and without the texture layer. The stills, looked at by you, and what you fixed after looking. Every contract change, and whether any existing test needed changing (it should not).
