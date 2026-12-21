`pnpm check` did **not** finish green inside the sandbox: lint and all 9 workspace typechecks passed, and 2,287 tests passed (3 expected fail), with 3 failures solely in unowned files caused by the sandbox returning `EPERM` instead of `ECONNREFUSED` on `127.0.0.1:1` (`apps/cli/src/commands/run-day.test.ts` × 2, `packages/workflows/src/review/review.test.ts` × 1). All owned unit tests pass (`packages/core/test/captions`: 19/19; `packages/media/test/transcribe`: 8/8).

## Step status

| Step | Status | Summary |
| --- | --- | --- |
| 1 | Done (git unavailable in sandbox) | Vitest 2 files / 16 tests passed; `@studio/core` and `@studio/media` typechecks passed; `.studio/ggml-large-v3-turbo.bin` SHA-256 matched `1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69`. `git status --short` and `git log --oneline main..HEAD` failed with `fatal: gitfile does not point to a valid repository` in the sandbox. |
| 2 | Done | Formatted `coverage.ts`, `transcript.ts`, `whisper.ts`, and `whisper.json` with Prettier; check passed and 16 tests passed. |
| 3 | Done | Added `speechStretches` to `packages/core/src/captions/coverage.ts` and added its test in `captions.test.ts` (fixed `reason` → `why` in `CutList.parse` input); 12 tests passed and `@studio/core` typecheck passed. |
| 4 | Done | Replaced `checkedTranscript` with non-throwing `checkCoverage` returning `CoverageCheck` (`ok: true \| false`) in `coverage.ts`; updated sparse-edit test and added idempotency and all-untrusted tests; 14 tests passed and `@studio/core` typecheck passed. |
| 5 | Done | Removed `speechRanges` and `checkedTranscript` usage in `packages/media/src/transcribe/transcript.ts`, used `speechStretches` and `transcriptCoverage`, added `NoWordsHeardError`, and updated/added tests in `transcribe.test.ts`; 20 tests passed and both typechecks passed. |
| 6 | Done | Exported `NoWordsHeardError` from `packages/media/src/transcribe/index.ts`; `@studio/media` typecheck passed and `grep` found no remaining `checkedTranscript` or `speechRanges` references. |
| 7 | Done | Synthesized Hindi audio with `say -v Lekha` (outside sandbox because sandboxed `say` produces empty 4096-byte AIFFs), converted to 16 kHz mono WAV with `ffmpeg`, recorded `packages/media/test/transcribe/whisper-hi.json` with `whisper-cli -ng` in the sandbox (`क्या आप जानते हैं कि 40 लाक लोग इसके बारे में नहीं सोचते?`), formatted it, and added the Hindi parse/romanise test; 7 tests passed. |
| 8 | Done | Added sentence-pass argument test (`-ml 70 -sow -et 2.2`) in `transcribe.test.ts`; 8 tests passed. |
| 9 | Done | Added grouping tests in `captions.test.ts` for never starting on a postposition, breaking at a ≥ 450 ms pause, and ending the last group at a trailing gap or the edit end; 17 tests passed. |
| 10 | Done | Added 30-word subtitle limit test (1–2 lines, ≤ 42 chars/line, monotonic cues, exact joined text) for both `toSrt` and `toWebVtt`; 18 tests passed. |
| 11 | Done | Added Devanagari correction test (`"नहीं"` → `roman: "nahi"`, `heard: "hi"`, `corrected: true`, times preserved); 19 tests passed. |
| 12 | Done | Updated `packages/media/test/transcribe/live.ts` to accept optional `language` (`argv[3]`, default `"en"`) and guard the fox assertion on `!process.argv[2]`. Both runs exited 0 (English fox run needed `BypassSandbox: true` for `say`; Hindi WAV run succeeded sandboxed on CPU fallback). |
| 13 | Done (git unavailable in sandbox) | Replaced `expect.stringMatching` inside `toMatchObject` in `captions.test.ts` to satisfy `@typescript-eslint/no-unsafe-assignment` and Prettier. ESLint printed nothing and Prettier reported all matched files formatted. Verified `packages/core/src/index.ts` ends with one `export * from "./captions";` line and `packages/media/src/index.ts` has one `export * from "./transcribe";` line (neither file was edited). `git diff` / `git status` could not run inside the sandbox. |

## What changed, file by file

- `packages/core/src/captions/coverage.ts`: Prettier-formatted; added `speechStretches`; replaced throwing `checkedTranscript` with `CoverageCheck` and `checkCoverage`, returning `{ ok: false, reason, coverage, findings }` when coverage < `0.75` or no trusted words remain.
- `packages/core/test/captions/captions.test.ts`: Added tests for `speechStretches`, `checkCoverage` refusal/idempotency/all-untrusted, Devanagari correction, postposition starts, 450 ms pause break, trailing-gap end vs edit end, and 2 × 42 subtitle limits; refactored the `toMatchObject` assertion on `refused.reason` to satisfy ESLint and Prettier.
- `packages/media/src/transcribe/transcript.ts`: Prettier-formatted; removed `speechRanges` and `checkedTranscript`; imported `speechStretches`, `Transcript`, and `transcriptCoverage` from `@studio/core`; added `NoWordsHeardError`; `assembleTranscript` reports `{ clampedWords, coverage, findings }` before throwing `NoWordsHeardError` only when `trusted.length === 0`, and otherwise returns the cleaned `Transcript`.
- `packages/media/src/transcribe/index.ts`: Exported `NoWordsHeardError` from `./transcript`.
- `packages/media/src/transcribe/whisper.ts`: Prettier-formatted only (no logic changes).
- `packages/media/test/transcribe/whisper.json`: Prettier-formatted only.
- `packages/media/test/transcribe/whisper-hi.json`: New recorded `whisper.cpp` 1.9.6 `-ojf -ml 1 -sow -l hi` fixture from `say -v Lekha` (Prettier-formatted).
- `packages/media/test/transcribe/transcribe.test.ts`: Updated the cue-only test to expect `NoWordsHeardError`; added tests for sparse transcript + `checkCoverage` refusal, Hindi fixture parsing/romanisation, and sentence-pass flags (`-ml 70 -sow -et 2.2`).
- `packages/media/test/transcribe/live.ts`: Added `Language.parse(process.argv[3] ?? "en")` and guarded the fox-sentence assertion behind `if (!process.argv[2])`.
- `docs/reports/k2-transcript-and-captions.md`: This report.

No changes were made to `packages/core/src/footage.ts`, `packages/core/src/hinglish/`, `packages/core/src/index.ts`, or `packages/media/src/index.ts`.

## Thresholds

- **Coverage threshold: `MIN_SPEECH_COVERAGE = 0.75`.** Kept because k1 retains 120 ms of padding around speech and pauses under 450 ms stay inside the cut, so even a clean transcript leaves some speech time without words. Recorded test runs measured `0.914` (English fox) and `0.923` (Hindi Lekha).
- **Confidence floor: `MIN_WORD_CONFIDENCE = 0.33`.** Kept as the mean token probability below which a word is more likely wrong than right in mixed-script speech.

## Clamped words

- `packages/media/test/transcribe/transcribe.test.ts` (FakeTranscriber test across a 500 ms join): `clampedWords: 1` (word `AI` 300–600 ms clamped to 300–500 ms on both clocks).
- Step 12 English live run (`say` fox sentence, single kept range):
  - `{ clampedWords: 0, coverage: 0.9141274238227147, findings: [] }`
  - `The quick brown fox jumps over the lazy dog.`
- Step 12 Hindi live run (`.studio/hi.wav hinglish`, single kept range):
  - `{ clampedWords: 0, coverage: 0.9228104898565067, findings: [] }`
  - `kya aap jaante hain ki 40 laak log iske baare mein nahi sochte?`
- Operator clip run (single kept range, no joins): `clampedWords: 0` for both `hinglish` and `en`.

## The whisper flags

`whisperArgs` emits:

- Word pass: `["-m", model, "-f", wav, "-l", language === "en" ? "en" : "hi", "-mc", "0", "-t", "4", "-nf", "-np", "-ojf", "-of", prefix, "-ml", "1", "-sow"]`
- Sentence (cues) pass: same prefix with `"-ml", "70", "-sow", "-et", "2.2"`
- CPU retry fallback (on non-ENOENT error): appends `"-ng"`.

Cited URLs in `packages/media/src/transcribe/whisper.ts`:

- `https://github.com/ggml-org/whisper.cpp/blob/master/README.md#word-level-timestamp-experimental`
- `https://github.com/ggml-org/whisper.cpp/blob/master/examples/cli/README.md`

Flags were confirmed locally against `whisper-cli --help` (whisper.cpp version `1.9.6`): `-m`, `-f`, `-l`, `-mc`, `-t`, `-nf`, `-np`, `-ojf`, `-of`, `-ml`, `-sow`, `-et`, `-ng`. Note: the remote GitHub README pages could not be fetched from this sandbox (no network).

## The operator clip run

Ran `.studio/operator-run.ts` (git-ignored) against `/Users/apple/Developer/video-studio/raw/372BF319-684A-43E1-9BF1-0E99DE9A123E.MP4` read in place, extracted to `.studio/operator.wav` (98.133375 s, 16 kHz mono PCM), with a single kept range `[0, 98133]`. Outputs saved to `.studio/operator-hinglish.json` and `.studio/operator-en.json`.

### `hinglish` (`-l hi`)

- Coverage: `0.9219120988862055` (`92.2%`), `checkCoverage` → `ok: true`
- `clampedWords`: `0`
- Words: `252` total, **`36` heard in Devanagari** (transliterated/garbled spellings of English speech, e.g., `अश्रा/ashra`, `उस्टें/ustein`, `पर्सिस्टंट/parsistant`, `मोड/mod`, `मतमेटिकल/matmetikal`, `प्रोल्म्स/prolms`, `एंड/end`, `मोर/mor`, `वेस्ट/waste`, `पूल्म्स/poolms`).
- Gaps (9):
  - `0–270` `low_confidence` (`"what"`)
  - `12000–12480` `low_confidence` (`"powerful"`)
  - `39500–40140` `no_words`
  - `43260–43670` `no_words`
  - `46150–48000` `no_words`
  - `60000–60380` `low_confidence` (`"listening"`)
  - `72020–72410` `low_confidence` (`"convert"`)
  - `84000–84320` `low_confidence` (`"कर"`)
  - `96000–98133` `low_confidence`
- Near 84 s (84–92 s): after dropping `कर` at `84000`, `-l hi` drifted into Devanagari garbling and repeated `दो/do` four times (`84320`, `85040`, `85100`, `85160`), `प्रोल्म्स/prolms` three times, and `एंड/end` three times at confidences `0.53–0.91`. Those repetitions did not cross `repetitionLoop`'s threshold (`> max(5, 40%)` or a 4× periodic run), so they stayed in the transcript.
- First 20 words (`heard / roman`):
  1. `if / if`
  2. `i / i`
  3. `told / told`
  4. `you / you`
  5. `that / that`
  6. `making / making`
  7. `ai / ai`
  8. `smarter / smarter`
  9. `doesn't / doesn't`
  10. `necessarily / necessarily`
  11. `require / require`
  12. `building / building`
  13. `a / a`
  14. `bigger / bigger`
  15. `ai / ai`
  16. `model / model`
  17. `let / let`
  18. `me / me`
  19. `explain / explain`
  20. `for / for`

### `en` (`-l en`)

- Coverage: `0.9860087839972282` (`98.6%`), `checkCoverage` → `ok: true`
- `clampedWords`: `0`
- Words: `290` total, `0` Devanagari words.
- Gaps (2):
  - `0–300` `low_confidence` (`"what"`)
  - `51380–51780` `low_confidence` (`"open"`)
- Near 84 s (84–92 s): clean English (`more time to solve problems and more ways to understand the world and somewhere in between this development ai evolving from something we questions into`).
- First 20 words (`heard / roman`):
  1. `if / if`
  2. `i / i`
  3. `told / told`
  4. `you / you`
  5. `that / that`
  6. `making / making`
  7. `ai / ai`
  8. `smarter / smarter`
  9. `doesn't / doesn't`
  10. `necessarily / necessarily`
  11. `require / require`
  12. `building / building`
  13. `a / a`
  14. `bigger / bigger`
  15. `ai / ai`
  16. `model / model`
  17. `let / let`
  18. `me / me`
  19. `explain / explain`
  20. `for / for`

## For other units

- **Trailing caption end (k5, per lead ruling):** The last caption ends at the start of a trailing gap rather than staying on screen over speech nobody could hear; without a trailing gap it ends at the edit end. k5 should require the last caption to end no earlier than the end of the last heard word and no blank screen gap > 400 ms except over a stretch marked as unheard.
- **Coverage refusal (k6):** `Transcriber.transcribe` no longer throws on low coverage. The pipeline must call `checkCoverage(transcript, speechStretches(cutList))` after `transcribe` and hold the video with `reason` when `ok` is `false`.
- **Empty transcript (k6):** `NoWordsHeardError` (exported from `@studio/media`) is thrown only when zero usable words remain after filtering.

## What you did not check

- `git status`, `git log`, and `git diff main -- packages/core/src/index.ts packages/media/src/index.ts` failed inside the sandbox (`fatal: gitfile does not point to a valid repository`). Please verify `git status` and the shared-index diff outside the sandbox.
- Did not re-run the 3 failing tests from `pnpm check` outside the sandbox (`apps/cli/src/commands/run-day.test.ts` × 2 and `packages/workflows/src/review/review.test.ts` × 1); all 3 failed because the sandbox returned `connect EPERM 127.0.0.1:1` instead of `ECONNREFUSED`.
- Did not run `scripts/ci.sh`'s `echo "== ci passed"` line because `pnpm test` exited 1 on those 3 sandbox `EPERM` tests.
- Did not fetch the remote whisper.cpp GitHub README pages (no network in sandbox); flags were verified against local `whisper-cli --help` (v1.9.6).
- Did not run the operator clip with a silence-cut `CutList` (used a single kept range over the full 98.13 s WAV as instructed in the step-by-step guide).
- Did not run `.studio/operator-run.ts` inside the sandbox after extraction (it failed inside the sandbox reading `/Users/apple/Developer/video-studio/raw/...` with `Operation not permitted`, and Metal GPU crashes inside the sandbox with `GGML_ASSERT(buffer)`); both extraction (`ffmpeg`) and transcription (`node --import tsx .studio/operator-run.ts`) ran with `BypassSandbox: true`.
- Did not test `packages/media/src/transcribe/whisper.ts` `ENOENT` handling or a live GPU-to-CPU fallback failure beyond Step 12's Hindi run (which exercised the CPU fallback automatically inside the sandbox).
