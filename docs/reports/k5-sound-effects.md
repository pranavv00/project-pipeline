Implemented the sound-effects library and final mixer in `@studio/media`. No new dependencies or copied audio assets.

### Files changed

- `sfx/sounds.ts` — 19 deterministic, original 48 kHz WAV generators, each documented with its purpose and synthesis method.
- `sfx/cues.ts` — picture-to-sound mapping, transient alignment, consonant protection, collision handling and repetition rules.
- `sfx/index.ts` — stereo mixer, music ducking, final loudness normalization and measurement, clipping detection and effect audibility checks.
- `sfx/sfx.test.ts` — six automated tests.
- `packages/media/src/index.ts` — one export line.

The new public API includes `effectWav`, `mixReelAudio`, `pictureSounds`, `mixLimits` and their associated types. No existing schemas changed.

### Measured demo

Generated narration, synthesized music and nine cues produced:

| Measurement | Result |
|---|---:|
| Integrated loudness | −14 LUFS |
| True peak | −8.41 dBTP |
| Clipped samples | 0 |
| Effects present | 9/9 |
| Strongest effect window | −26.67 dBFS |
| Active channels | 2/2 |

I chose a −1.5 dBTP ceiling, ±1 LU loudness tolerance and an 8 dB music duck during speech. The mixer never ducks narration for an effect.

### Verification

- `pnpm exec vitest run packages/media/src/sfx/sfx.test.ts` — **6 passed**.
- `pnpm exec eslint packages/media/src/sfx` — passed.
- `pnpm --filter @studio/media typecheck` — passed.
- `pnpm check` — lint and typechecking passed. The full test run reported 1,727 passed, 11 timeouts and three expected failures. All seven affected video-rendering and encoding tests subsequently passed individually.

**Remaining uncertainty:** Four unrelated timeout cases were not rerun. macOS `say` returned empty audio, so verification used generated voice tones. I measured the audio but did not listen to it.

Changes are uncommitted and confined to the requested files.