Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

Design section 7. Start now with the engine and styles; write the film-to-plan function once lf1 is on `main`.

## Read

`packages/media/src/music/index.ts` (today's `SynthMusic`), `media/src/sfx/index.ts` (the measured mix, `mixLimits`, how loudness is metered), `render/src/driver/index.ts` (how music is mixed under the voice today). Sources: https://ccrma.stanford.edu/~jos/pasp/Karplus_Strong_Algorithm.html , https://ffmpeg.org/ffmpeg-filters.html#afir , https://ffmpeg.org/ffmpeg-filters.html#loudnorm .

## Yours

New `packages/core/src/score.ts` (`ScorePlan`). `Mood` (`core/src/film.ts`) and `ScoreStyleId` (`core/src/look-pack.ts`) belong to lf1; until lf1 is on `main`, use the values listed in design sections 2 and 7 in a local type and switch to the imports when it lands, `packages/media/src/music/` (engine, instruments, styles, `scorePlanForFilm`, ducking, reverb, master), `apps/cli/src/commands/score-demo.ts`, and their tests. Not yours: `render/src/driver/` (lf11 switches the driver to the new engine and deletes `SynthMusic`).

## Build

1. A score engine in plain TypeScript writing `Float32Array` at 48 kHz stereo. No Web Audio polyfill, no samples, no network.
2. Instruments: Karplus-Strong pluck (harpsichord), additive organ, FM e-piano and bell, detuned-saw pad with a lowpass envelope, sine bass, noise drums (kick, snare, hat). ADSR on every note.
3. Score styles as data: `baroque_pluck`, `tape_fifties`, `terminal_pulse`, `winter_drone`, `fm_eighties`, `neural_ambient`, `neutral_bed`. Each sets mode, a progression pool, tempo range, instruments, density, filter and reverb.
4. Music, not tones: voiced chords with common tones held and other voices moving by step, humanised timing (about ±15 ms) and velocity (about ±10%), layers entering and leaving by section, swells into chapter boundaries, a stop before a marked boom.
5. `scorePlanForFilm(film)`: one segment per chapter from its look pack's score style and the chapter's mood, sections at scene changes, hits at marked cues.
6. Mix helpers: ducking as gain automation from word times (about −12 dB under speech, 80 ms attack, 400 ms release), light reverb on the music bus through `afir` with a generated impulse, two-pass `loudnorm` master, then measured again against `mixLimits`.
7. `pnpm studio score-demo` writes 30 seconds of each style and a 3-minute run through four styles with chapter swells to `.studio/proofs/score/`.

## Tests

Same seed and plan give the same samples (hash); every style stays within its tempo and mode; ducking lowers the music under words and restores it in gaps; the mastered demo measures −14 LUFS ±1 and at most −1.5 dBTP.

## Report, in addition to the usual

Time to render 15 minutes of score on this machine. The demo files, listened to by you as far as you can (say if you could not), and which style is weakest.
