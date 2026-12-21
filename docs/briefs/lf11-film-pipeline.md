Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

Design sections 2, 5, 9, 11 and "What changes in existing contracts". Starts after lf1, lf9 and lf10 are on `main`; uses whatever of lf2 to lf8 is on `main` and works without the rest.

## Read

`docs/guide/how-it-works.md` (stages, states, artifacts), `packages/workflows/src/production/`, `packages/agents/src/roles/plan-scenes.ts`, `packages/render/src/driver/` (lf1's `film.ts` included), lf4's `media/src/music/`, lf8's `media/src/sfx/`, lf9's checks and `fallbackScene`, lf10's facts. https://platform.claude.com/docs/en/build-with-claude/prompt-caching and `docs/briefs/te1-token-efficiency.md` for how role calls are measured.

## Yours

New `packages/agents/src/roles/outline-film.ts`; `agents/src/roles/plan-scenes.ts` (chapter mode; the part catalog as a stable first block so later chapters read it from the cache; only parts allowed in the chapter's look; `onScreenFacts` in its check); `packages/workflows/src/production/` (the film orchestration: outline, per-chapter write, claim check, plan, stills check with scene-scoped repair, render, mix; artifacts per chapter; resume at the first chapter without one); `packages/render/src/driver/index.ts` and `driver/film.ts` (chapters in parallel up to a limit, each its own browser; voice, score and cues mixed once; `SynthMusic` deleted with its one caller migrated); new `packages/core/src/film-hook.ts` (choosing the hook's scenes from the finished plan) and credits filling; `apps/cli/src/commands/film.ts`; artifact kinds in `packages/core/src/artifacts.ts` (add lines only); and their tests.

## Build

1. `pnpm studio film --brand <slug> --topic "..." [--chapters N] [--minutes M]` runs a film through the same 12 states, with per-chapter artifacts inside `scripted`, `planned` and `rendered`.
2. The outline names chapters, years, a look pack and mood per chapter, and the facts each must cover. Code validates it with `validateFilm`.
3. A failing still check re-plans that scene alone; after two failures the scene becomes `fallbackScene` and the chapter continues. A scene that fails to render twice does the same.
4. Hook last: code picks 8 to 12 scenes with years and anchors from the finished plan for `flash_montage`, then the reveal (`code_scroll` of real part sources, `script_scroll` of the real script, `waveform_reveal`) and `year_rewind`, if lf5's parts are on `main`; otherwise the film starts at the cold open and the report says so.
5. Chapter-parallel render with a limit taken from the machine's cores; resume after a kill skips finished scenes and chapters.
6. Record tokens per role for the run.

## Tests

With recorded agents: a three-chapter film reaches `rendered`; killing the run after chapter 2 and rerunning renders only chapter 3; one planted bad scene is re-planned alone and the rest stay cached; a scene that never passes becomes a fallback and the film still renders; more than 10% fallback holds the video.

## Report, in addition to the usual

A 3-minute, three-chapter film on a topic of your choice made live if an agent provider is configured, else from recordings: render time, tokens per role, and the stills.
