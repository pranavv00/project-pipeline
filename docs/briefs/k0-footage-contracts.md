Goal: Studio makes videos from nothing but a topic. The operator also films themself, and has a second project, kinoedits, that edits a raw talking-head clip into a finished reel with real craft: silence cuts, Hinglish captions, a hook, fourteen kinetic looks, sound design, a quality pass. They asked for that craft to be built into Studio properly, because kinoedits itself is not built for a production system. Your job is the first step: fix the contracts and the plan that every later worker builds against. You write types, a short architecture note and six briefs. You write no stage logic.

## Read first

- `docs/research/kinoedits-engine-inventory.md`: how the engine works, its data files, each look, and in section 10 the 25 gaps for unattended use.
- `docs/research/kinoedits-skills-inventory.md`: the shared pipeline with its numbers, all 24 skills, and the craft rules. It is long; read sections 1, 3, 4 and 6 in full and section 2 for the six looks named below.
- The originals when an inventory is not enough: `/Users/apple/Developer/video-studio/` (read only; do not run anything there). Its `Edited-video/` holds finished outputs and `raw/` one raw clip of the operator. Never copy footage, frames or sound from that folder into this repo.
- Studio: `docs/BRIEF.md` (the rules), `docs/briefs/common-rules.md`, `PROGRESS.md` (decisions), `docs/guide/how-it-works.md`, and the code you will extend: `packages/core/src/` (`scene.ts`, `media.ts`, `script.ts`, `package.ts`, `review.ts`, `video-state.ts`, `artifacts.ts`, `brand.ts`), `packages/render/src/`, `packages/media/src/`, `packages/workflows/src/production/` (the pattern every stage follows).

## Decisions already made by the lead

These bind you. If the code shows one is wrong, say so with the evidence instead of working around it.

1. **One renderer.** Studio renders with Remotion. The kit writes HTML, CSS and GSAP for another renderer, fetches scripts from a CDN at render time and estimates text width by counting characters. Its looks are ported to Remotion components in `packages/render`, with text measured, fonts bundled and nothing fetched at render time. The Python engine is the reference for behaviour, never a dependency.
2. **A plan that does not know the renderer.** Everything decided about an edit (what is kept, what is said and when, what each sentence means, which look, which captions, which sounds) lives in one versioned, validated plan. Rendering reads the plan and decides nothing.
3. **The same gates.** A filmed video is a row in the same state machine, written only through `applyVideoEvent`, packaged, reviewed by the independent reviewer, scheduled and published like any other. Nothing about footage may open a way around the review gate.
4. **The operator's own footage only.** A clip comes from a local file the operator declares to be their own, and that declaration is stored with the video. No clip is fetched from a URL. This is rule 1 of the brief.
5. **Six looks first.** Eight of the fourteen looks need the speaker cut out from the background. Those wait. The first six are the ones that do not: `minimal`, `editorial`, `data`, `explainer`, `yellow`, `collage`.
6. **No sound or model is copied without a known source.** The kit's sound effects have no recorded origin. Sounds are synthesised in code, as Studio's music already is. Fonts in the kit are under the Open Font License and may be used.
7. **Hinglish is a first-class caption language**, written in Roman script, with the kit's spelling rules and its 2,134 test cases carried over as tests.
8. **Checks are code.** The craft rules in the skills (hook, pacing, captions, sound, quality) become checks that fail a video with a reason, not prose for an agent to remember.

## Deliver

1. **`packages/core/src/footage.ts`**: zod schemas and their types, each with a one-line doc comment, exported from the package. At least: the source clip (the ownership declaration, what the probe found, a content digest); the cut list (ranges kept, in source time, and why each cut was made); the transcript (words with start and end in both source time and cut time, confidence, language, and the Roman spelling where the speech is Hindi); a beat (a sentence or thought, its kind, its emphasis, any number, list or comparison it carries); a caption group; a sound cue; the framing track (the crop over time); the look and what it requires; the hook; and the edit plan that holds them, with a schema version. Put the invariants in the schemas: times finite, ordered, non-negative and inside the clip; indices in range; every caption word traceable to a transcript word. Add a test file with one small valid plan and one failing case for each invariant.
2. **How a filmed video moves through the existing states.** Which of the twelve states it passes through, which event carries it into each, which artifacts it writes (name the new artifact kinds), and what stands in for the written script, the scene plan and the sources at each gate. In particular: what the independent reviewer is shown for a filmed video, and which of its checks apply when the words are the operator's own speech instead of a script written from sources. Do not change the state machine; if it cannot carry footage as it is, say exactly what is missing.
3. **Module boundaries.** Which package owns each stage and why, in the house pattern: pure orchestration that takes its activities as an argument, idempotent activities, plain JSON between them, time from the runtime clock. Where pure text logic lives (romanisation, caption grouping, sentence meaning, hook scoring, look choice).
4. **`docs/guide/footage.md`**: one page an operator and a worker can both read. What footage mode is, the stages in order with what each writes, the decisions above in a sentence each, and what is not built yet. Plain sentences, no promises.
5. **Six briefs**, `docs/briefs/k1-*.md` to `k6-*.md`, in the style of the existing ones (`docs/briefs/f3-publish-timing.md` is a good model: goal, what to read, files that are theirs and not theirs, what to do, tests, finishing). Each must stand alone, name the inventory sections and line ranges it needs, and own files no other brief owns, so all six can run at once after the contracts land:
   - **k1 clip intake and cutting**: validating and normalising any clip a phone produces (rotation, variable frame rate, HDR, odd codecs, no audio, no speech), silence cutting with a cut list that is verified against the output, and framing the speaker for 9:16 and 16:9.
   - **k2 transcript and Hinglish**: local transcription with word timings, coverage and confidence checks, the romaniser ported with its test cases, caption grouping, and subtitle sidecars.
   - **k3 meaning, hook and plan**: sentence grouping, beat kinds, emphasis, numbers and lists, hook candidates and scoring, look choice, and the builder that turns a transcript into a valid plan with a record of every decision.
   - **k4 the reel kit and the first two looks**: the footage layer, the caption layer, the shared cutaway parts and icons in Remotion, then `minimal` and `editorial`, each compared with frames from the kit's own outputs.
   - **k5 sound**: a synthesised effect set, the rules for when each plays, and a final mix measured for loudness and peaks.
   - **k6 the footage pipeline**: the orchestration, the activities, `pnpm studio edit`, the quality checks from the skills as code, and the reviewer's inputs for a filmed video.
   The other four looks, the cutout looks and using looks on generated videos are later work: list them at the end of the guide page, do not brief them.

## Rules

- Work only in your worktree. Leave your changes uncommitted. Do not push.
- You add types, one test file, one guide page and six briefs. No stage logic, no new dependency.
- `pnpm check` must pass from the worktree root. Run it once at the end.
- Write for a reader who was not here: every brief must make sense to a worker who has read nothing else but the files it points to.

## Report

The contracts, with the reason for each choice that was not obvious. How a filmed video maps onto the states and the review gate, and anything the state machine cannot carry. The six briefs in a line each, and the files each owns. Anything in the inventories that contradicts the lead's decisions. What you did not check.
