Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

Design section 6. This unit can start now; it does not need lf1.

## Read

`packages/media/src/voice/` (the `VoiceProvider` interface, `buildVoiceTrack`, the per-line cache and `validate`), `media/src/speech/` (pronunciation and numbers in words), `media/src/transcribe/` (whisper.cpp word times), `packages/core/src/config.ts`. Then the primary sources: https://huggingface.co/hexgrad/Kokoro-82M , https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md , https://github.com/hexgrad/kokoro , https://github.com/hexgrad/kokoro/blob/main/kokoro.js/README.md , and `kokoro/pipeline.py` in that repository for how timings are made.

## Yours

`packages/media/src/voice/kokoro.ts`, `voice/align.ts`, `voice/audio.ts` and `voice/index.ts` (timing kind on each clip), `media/src/speech/` (phoneme entries), the `VOICE_PROVIDER` value `kokoro` in `packages/core/src/config.ts` (add only), `.env.example` (add only), and their tests. Not yours: `packages/core/src/media.ts` (lf1 adds `VoiceTrack.timing`; if it is not on `main` when you finish, return the timing kind beside the track and say so).

## Build

1. `KokoroVoice` through kokoro-js in Node, model weights downloaded once to a cache folder and pinned by file digest, as the transcriber pins its model. q8 by default; say what you measured for the others.
2. Word timings, in this order: durations from the model if kokoro-js exposes them (find out from its source; the README does not say); else align the known words of the line to whisper.cpp's word times on the synthesised audio, with the existing transcriber; else spread the measured line length over the words by syllables. Record which path produced each line. The existing `validate` must pass on every path.
3. Pronunciation: the brand dictionary gains phoneme entries written `/ipa/`. Kokoro receives them as `[word](/ipa/)` markup if kokoro-js supports it (check its source), and every other provider receives the respelling. Spoken words in timings stay the original words, so captions show "Leibniz", not the respelling.
4. English voices and the four Hindi voices exposed by id. Hindi through the same provider; if kokoro-js cannot phonemise Hindi, say exactly why and stop there for Hindi.
5. Measure on this machine: real-time factor for a 30-second English line and a Hindi line, first-call load time, memory.

## Tests

The voice track for a three-line script has increasing word times on every path; a phoneme entry changes the audio but not the caption text; a cached line is not synthesised again; a missing model fails with a message naming the folder and the download step. Model-running tests go behind a `pnpm test:voice` script, not `pnpm check`.

## Report, in addition to the usual

The measured numbers. Which timing path kokoro-js actually supports. What `phonemizer` (a dependency of kokoro-js) contains: it is labelled Apache-2.0 and describes itself as built on eSpeak NG, which is GPL-3.0. Quote both licence files and say what ships inside the npm package. Do not decide the licence question; report it. Three short WAV samples (two English voices, one Hindi) in `.studio/proofs/voice/` for the operator to hear.
