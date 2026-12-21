Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

Design section 8. Start the sounds now; the kits need lf1's `packages/core/src/cues.ts` and `packages/media/src/sfx/film.ts` on `main`.

## Read

`packages/media/src/sfx/` in full (recipes, cue names, the mixer and its measured limits), the sound craft rules in `packages/core/src/craft/registry.ts` (`sound_loud_spacing`, `sound_no_triple_repeat`), and lf1's cue vocabulary.

## Yours

`packages/media/src/sfx/sounds.ts` (new recipes, existing ones unchanged byte for byte), new `sfx/kits.ts` (one kit per look pack: cue name to sound and gain), `sfx/film.ts` once lf1 has merged it (switch its default table to the kits), new `sfx/placement.ts` (moving an effect off a stressed word), `apps/cli/src/commands/sfx-sheet.ts`, and their tests.

## Build

1. Synthesised sounds, no samples: manual typewriter key and carriage return, terminal key, projector start and loop, relay click, gear turn, tape step, Go stone on wood, chess piece, checker, TV static burst, heartbeat, deep boom, rewind, ruler slide, bell, card in and out, glitch variants. Each with a one-line description of how it is made, like the existing recipes.
2. Kits for every look pack on `main`, so `type_key` is a heavy typewriter in `engraving` and a soft click in `crt_green`.
3. Placement: an effect that lands on a stressed word of narration (a word with a highlight or a number) moves to the nearest gap within 250 ms or is dropped; dense runs are thinned by the existing rules.
4. `pnpm studio sfx-sheet` writes every sound and a 20-second demo per kit to `.studio/proofs/sfx/`.

## Tests

Every cue name has a sound in every kit; recipes are deterministic (hash); placement never puts an effect inside a stressed word; the mixed demo stays within `mixLimits`.

## Report, in addition to the usual

Which sounds you think are weakest after listening, and why.
