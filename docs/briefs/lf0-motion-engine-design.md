Goal: the operator showed a prompt (`docs/research/documentary-prompt-example.md`) that produced a 15-minute documentary built entirely in code: a hook with flash cuts and a reveal, chapters with title cards and a timeline ruler, a different visual look per era, every narration line animated literally (a working Turing machine, a perceptron learning, a Go board, attention arcs), people shown as name cards and never as faces, burned-in subtitles timed to each sentence, open-source TTS synthesised sentence by sentence with timings, a score that changes with the era, a sound effect for every on-screen action, music ducked under the voice, and still frames checked for overlaps before rendering. Their words: whenever Studio gets a topic and a script, the video "should be crazy, crazy, crazy", for many users and many videos, with "so many animations, so many sound effects, so many motion graphics, so many captions", and as "a full system which won't be breaking".

Do deep research on how to make that repeatable, then design how Studio does it for any topic, short or long, and break the build into units. You write a design document and briefs. You write no product code.

## Read first

- The example prompt, and the result of running it if it exists: `/Users/apple/Developer/studio-experiments/ai-documentary/` (`NOTES.md`, `facts.md`, the source it wrote, its frames; read only, run nothing there).
- Studio as it is: `docs/guide/how-it-works.md`, `docs/guide/footage.md`, `PROGRESS.md`. The renderer: `packages/render/` (15 components, 5 styles, the reel kit and its looks, the icon set, text measuring, the renderer patch). Voice and sound: `packages/media/src/` (voice with word timings, `sfx/` synthesised effects and the measured mix, music). The script and scene plan: `packages/core/src/script.ts`, `scene.ts`, `footage.ts`, and the writer and scene-planner roles in `packages/agents/src/roles/`. The craft checks: `packages/core/src/craft/`, `packages/media/src/reel-qa/`. The frame check.
- The operator's kinoedits skills inventory, `docs/research/kinoedits-skills-inventory.md`, for the craft rules already adopted.

## Research, with sources

Check current official docs and primary sources, and cite them:
1. **Renderer.** The example draws with `@napi-rs/canvas` piped to FFmpeg. Studio renders with Remotion (a recorded decision: one renderer). Compare the two for long-form (15 minutes and more), render speed, determinism, memory and parallel chapter rendering, and say whether Studio keeps Remotion for all of it. If something in the example cannot be done well in Remotion, say what and how instead.
2. **Open-source TTS** with timings: Kokoro and its alternatives. Licence of the code and of the weights (commercial use matters: other creators will use Studio), languages including Hindi, voice quality, speed on a laptop CPU and Apple silicon, word or sentence timings, and pronunciation control (respelling, phonemes). Which to support first, behind Studio's existing voice interface.
3. **Generated score.** How to synthesise music that changes with mood or era, in code, without licensed samples: what makes it sound like music and not tones. Ducking, light reverb, loudness for YouTube.
4. **Motion graphics at scale.** How a library of animated explainer parts (timelines, name cards, diagrams, state machines, boards, charts, networks, arcs, typewriters, code scrolls) can be described as data so an agent picks and fills them and code draws them, and what stops it looking templated.
5. **Not breaking.** Still-frame checks before the full render (overlap, clipping, unreadable text, contrast), per-scene render caching and resume, chapter-level parallel rendering, and how to fail one scene without losing the film.
6. **Facts.** How the writer and reviewer keep every date, number and quote checked, with no invented quotes, at this length.
7. **Tokens.** How to get this quality from the fewest tokens: which parts are code, which are agents, and how much each agent call sends. The operator asked for the best output with the least token use.

## Design

`docs/design/motion-engine.md`: a scene grammar (a typed plan a long video is made of: chapters, beats, a look per segment, the motion part each beat uses with its data, the sound cues each triggers), a motion-parts library organised by kind with how parts are added, look packs (an era or mood as data: palette, texture, type, grain, transitions, score style), long-form structure (hook, chapters, title cards, epilogue, credits), the voice and timing pipeline, the score and effects pipeline, the checks at each stage, and how it reuses what exists (the scene plan, the components, the styles, the reel kit, the craft checks) instead of building a second system. Say plainly what changes in the existing contracts.

Then briefs `docs/briefs/lf1-*.md` onward, one per unit, each owning files no other owns, in the style of `docs/briefs/f3-publish-timing.md`, so builders can run side by side. The first unit should prove the grammar end to end on a short chapter before the library grows. Include one unit whose proof is remaking the example documentary's first two chapters through Studio.

## Rules

Work only in your worktree; leave changes uncommitted. Change no product code. Report the research findings in a line each with their source, the design decisions, the units in a line each, and anything only the operator can decide (licences, voices, costs).
