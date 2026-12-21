Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

Design sections 3 and 5. Starts after lf1 is on `main`.

## Read

lf1's `packages/core/src/parts/` and `cues.ts`, its three parts in `packages/render/src/remotion/components/`, `render/src/remotion/motion.ts`, `render/src/layout/`, and the hook and epilogue in `docs/research/documentary-prompt-example.md`.

Shared lists you may only add lines to, in the style already there: `packages/core/src/components.ts` (`COMPONENT_IDS`), `packages/core/src/parts/index.ts`, `packages/render/src/remotion/components/index.ts`, `packages/core/src/index.ts`, `packages/render/src/index.ts`, `packages/media/src/index.ts`, `packages/core/src/craft/registry.ts`, `apps/cli/src/commands/index.ts`, any `package.json`.

## Yours

New parts, each as `packages/core/src/parts/<id>.ts` and `packages/render/src/remotion/components/<id>.tsx` with tests: `portrait_initials`, `script_scroll`, `press_clipping`, `year_rewind`, `odometer`, `flash_montage`, `credits_roll`, `code_scroll`, `waveform_reveal`. New `packages/media/src/waveform.ts` (one amplitude per frame from a WAV, for `waveform_reveal`).

## Build

1. Each part with its props schema (length limits that keep text inside the safe area), manifest (`kind`, `note`, `actions`, `cues`, `busiestAt`, `minMs`), seeded variation, and drawn for both aspects in every look pack on `main`.
2. `flash_montage` takes scene references, not images: it draws each referenced scene's `SceneView` at a frozen frame with its year, cutting faster over a heartbeat, and ends on a `boom` cue. Its props carry scene ids and frames; the film supplies those scenes.
3. `code_scroll` and `script_scroll` take text supplied by code (the film's real part sources and its real script), never written by an agent. Their schema says so and lf11 fills them.
4. `credits_roll` is filled from `Script.sources` by a pure function in its part file.
5. `press_clipping` draws a period newspaper headline in our own words, always labelled "illustration".
6. `portrait_initials` and every people part: initials, name, dates, role. Never a face, never a silhouette that reads as a real person.

## Tests

Each part renders a still at its `busiestAt` in both aspects with no overflow (behind `pnpm test:render`); each part's cues follow its props; `credits_roll` lists every source once.

## Report, in addition to the usual

A contact sheet of every new part in two look packs, looked at by you, and what you fixed after looking.
