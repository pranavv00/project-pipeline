# k5 craft checks

## Step summary

- Step 1 (confirm starting state): done — `vitest` passed 2 files / 26 tests; `@studio/core` and `@studio/media` typechecks exited 0.
- Step 2 (registry freeze comment and rule slug test): done — updated `DEFAULT_FREEZE_NOISE` comment verbatim and added `"every rule id is a valid CraftFinding rule slug"` (27 tests in `plan.test.ts` after steps 2, 3, and lead ruling).
- Step 3 (missing transcript-gap plan tests): done — added caption key-word gap and number-cue gap tests in `plan.test.ts`.
- Step 4 (core package checks): done — `@studio/core` typecheck and `eslint` on `packages/core/src/craft` and `packages/core/test/craft` exited 0.
- Step 5 (`checkRender` `aspect` option): done — added optional `aspect?: AspectRatio` to `CheckRenderInput` (defaulting to `plan.aspects[0] ?? "9:16"`) and added the `16:9` aspect mismatch test.
- Step 6 (isolated resolution, audio format, and plan length tests): done — extended `generateBaseReel` with `size`, `sampleRate`, and `editList`, and added the three isolated failure assertions.
- Step 7 (still speaker is not frozen): done — added the synthetic still speaker test with moving 200x80 px mouth; passed with `[]` findings.
- Step 8 (mixer target agreement): done — verified `CRAFT_RULES.render_loudness` matches `mixLimits` (`-14` LUFS, `1` LU tolerance) and `mixLimits.truePeakDbtp` (`-1.5`) `<=` `CRAFT_RULES.render_true_peak.threshold.maxDbfs` (`-1.0`).
- Step 9 (contact sheet covers whole reel): done — existing 90 s blue/red test passes, spreads 24 frames over the clip (8x3 portrait, 6x4 landscape; fast-seeked inputs joined with `concat` and `tile`, JPEG quality stepped 4..27 and cell width stepped down to stay under 400,000 bytes).
- Step 10 (format, lint, typecheck owned files): done — `prettier --write` formatted 7 files, `prettier --check`, `eslint`, both typechecks exited 0, and `vitest` passed 2 files / 34 tests (26 starting + 1 step 2 + 2 step 3 + 1 lead ruling + 1 step 5 + 1 step 6 + 1 step 7 + 1 step 8).
- Finishing: done — `pnpm check` passed lint, all 10 package typechecks, and 116/118 test files (2294/2300 tests; 3 expected fail; 3 unrelated sandbox `EPERM` failures outside owned files detailed below). Kit reel check ran on `reel-a-minimal.mp4` read in place and produced `.studio/runs/k5/reel-a-minimal-sheet.jpg`.

## Files changed

- `packages/core/src/craft/registry.ts` — replaced the `DEFAULT_FREEZE_NOISE` doc comment with the tuned talking-head comment and updated the descriptions of `final_caption_hold` and `dead_stretch` to match the lead ruling (no rule id, severity, or threshold number changed).
- `packages/core/src/craft/plan.ts` — applied the lead ruling: `final_caption_hold` checks `lastCaption.endMs` against the last heard word's `cutEndMs` (within `endToleranceMs`), and `dead_stretch` excludes `plan.transcript.gaps` (stretches marked as unheard).
- `packages/core/test/craft/plan.test.ts` — added rule-slug validation, both missing `no_word_timed_in_gap` tests (caption key word and number cue), updated the `SCHEMA_FIXTURE_PLAN` and `final_caption_hold` expectations for the lead ruling (dropping the last word from group 3 because `EditPlan.parse` already forbids `g.endMs < last.cutEndMs` at `packages/core/src/footage.ts:950`), and added the lead-ruling test covering both sides of `final_caption_hold` and `dead_stretch` on a trailing unheard vs unmarked stretch.
- `packages/media/src/reel-qa/check-render.ts` — added `aspect?: AspectRatio` to `CheckRenderInput`, defaulting to `plan.aspects[0] ?? "9:16"`.
- `packages/media/src/reel-qa/contact-sheet.ts` — Prettier formatting only.
- `packages/media/src/reel-qa/sync.ts` — Prettier formatting only.
- `packages/media/test/reel-qa/reel-qa.test.ts` — added `aspect` override test, optional `size`/`sampleRate`/`editList` options on `generateBaseReel`, isolated resolution/44.1 kHz/duration test, synthetic moving-mouth still-speaker test, and `mixLimits` agreement test.
- `docs/reports/k5-craft-checks.md` — this report.

Scratch files written under git-ignored `.studio/runs/k5/`: `kit-reel.mts`, `measure-kit.mts`, `reel-a-minimal-sheet.jpg`, `frame-21.5s.jpg`.

## Rule registry (`CRAFT_RULES`)

| Rule id | Checks | Severity | Threshold | Source |
| --- | --- | --- | --- | --- |
| `first_frame_designed` | plan | fail | caption, title strip or card on screen within 34 ms of 0 | skills inv. 1.3 stage 8 (L401-402), 3.1, 6.3 (L2099) |
| `first_picture_change` | plan | fail | 1500 to 3600 ms, on a spoken word within 34 ms | skills inv. 3.1 (L1400) |
| `no_early_card_over_face` | plan | fail | no card before 3000 ms while a face is framed | skills inv. 3.1 (L1398), 6.3 (L2098) |
| `picture_change_interval` | plan | fail | at most 2000 ms between changes; `explainer` 3000 ms | skills inv. 1.3 stage 8 (L383), 3.2, 6.3 (L2101) |
| `cutaway_spacing` | plan | fail | `LOOKS[look].cutaways.minGapMs` | footage.ts `LOOKS` |
| `cutaway_share` | plan | fail | `LOOKS[look].cutaways.maxShare` | footage.ts `LOOKS` |
| `key_word_count` | plan | fail | 2 to 4 key words in the clip (not for `typography`) | skills inv. 1.3 stage 8 (L384), 3.3 (L1489) |
| `caption_group_size` | plan | fail | `LOOKS[look].captions.minWords` to `maxWords` | footage.ts `LOOKS`, skills inv. 6.4 (L2111) |
| `caption_group_chars` | plan | fail | `LOOKS[look].captions.maxChars` | footage.ts `LOOKS`, skills inv. 6.4 (L2111) |
| `caption_read_time` | plan | fail | at least 500 ms and at most 21 characters per second | skills inv. 3.6 (`line_unread`); Studio floor |
| `dead_stretch` | plan | fail | nothing changing for more than 400 ms (outside `transcript.gaps`) | skills inv. 3.2, 3.6 (L1612); lead ruling |
| `no_word_timed_in_gap` | plan | fail | no card, key-word caption or number cue inside a transcript gap | engine inv. gap 12 (L1193) |
| `sound_loud_spacing` | plan | fail | 500 ms between loud cues; loud = gain above -18 dB and not `click_soft` or `tick` | skills inv. 1.3 stage 9 (L426), 3.5 (L1564) |
| `sound_no_triple_repeat` | plan | fail | at most 2 of the same effect in a row | skills inv. 3.5 (L1566), 6.7 (L2168) |
| `final_caption_hold` | plan | fail | last caption ends no earlier than the end of the last heard word (within 34 ms) | skills inv. 1.3 stage 8 (L409), 3.3 (L1488); lead ruling |
| `final_card_hold` | plan | fail | last card ends within 34 ms of the end, when there are cards | skills inv. 1.3 stage 8 (L410) |
| `render_video_format` | render | fail | `h264`, `yuv420p` | skills inv. 3.6 (L1607) |
| `render_resolution` | render | fail | `RENDER_SIZES[aspect]` | engine inv. 4.5 (L671) |
| `render_constant_fps` | render | fail | every frame step 33.3 ms within 2 ms, mean 30 fps within 0.01, from frame timestamps | skills inv. 3.6 (L1607), engine inv. 4.5 (L685) |
| `render_audio_format` | render | fail | `aac`, 48000 Hz, 2 channels | skills inv. 3.6 (L1608) |
| `render_av_sync` | render | fail | audio and video stream lengths within 34 ms | skills inv. 3.6 (L1609) |
| `render_loudness` | render | fail | -14 LUFS within 1.0 LU | skills inv. 6.7 (L2162), engine gap 22 (L1215) |
| `render_true_peak` | render | fail | at or under -1.0 dBFS | skills inv. 1.3 stage 9 (L428), 6.7 (L2163) |
| `render_black_stretch` | render | fail | no `blackdetect` stretch over 0.4 s (`pix_th=0.1`, `pic_th=0.98`) | skills inv. 3.6 (L1612), engine gap 23 (L1217) |
| `render_frozen_stretch` | render | fail | no `freezedetect` stretch over 0.4 s at `n=0.001` | skills inv. 3.6 (L1612), engine gap 23 (L1217) |
| `render_voice_sync` | render | fail | voice within 34 ms of the cut file at start, middle, end; search ±250 ms over 4000 ms windows; correlation at least 0.2 | skills inv. 3.6 (L1614) |
| `render_duration` | render | fail | file length within 34 ms of `plan.cut.cutDurationMs` | engine inv. 4.5 (L685) |

Note on the lead ruling: `final_caption_hold` now reads `endToleranceMs` (`FRAME_TOLERANCE_MS`, 34 ms) from `CRAFT_RULES` against `plan.transcript.words.at(-1).cutEndMs` instead of `plan.cut.cutDurationMs`. Because `EditPlan.parse` already rejects any caption group ending before its own last word (`packages/core/src/footage.ts:950`), `final_caption_hold` fails a schema-valid non-typography plan when `captions.groups` is empty or ends before the final transcript word. `dead_stretch` merges `plan.transcript.gaps` into the active intervals so stretches marked as unheard are exempt from the 400 ms limit.

## Contradictions settled

- Loudness. The kit says -14 to -12 LUFS, its sound note says -14, `review.py` accepts -16.5 to -13. We use Studio's `TARGET_LUFS` -14 within 1.0 LU, because the sound mixer (`mixLimits` in `packages/media/src/sfx/index.ts`) normalises to exactly that.
- True peak. Documents say -1, -1.2 and -1.5 dBFS. We check -1.0 dBFS on the final file. The mixer aims at -1.5 dBTP, and the 0.5 dB between them is headroom for AAC encoding.
- Change interval. The master says 1 to 2 s, proof-explainer 1.5 to 3 s. We use 2000 ms, and 3000 ms for `explainer` only.
- Contact sheet. The kit's `7x3` sheet at 2 fps covers only 10.5 s (contradiction 6.8). Our sheet spreads 24 frames over the whole file.
- Loudness meter. We measure with FFmpeg `ebur128=peak=true`, as `review.py` does. The mixer's own meter (`loudnorm` in `sfx/index.ts`) is private to that file and not exported, so we cannot reuse it without touching a file that is not ours.

## Rules left unmeasured

- Sound judged by ear (balance, harshness, naturalness, emotional fit of SFX): requires human listening (skills inventory 3.5, 4.5; `reel-sound-design`).
- Colour accuracy on a phone screen and platform re-compression artifacts: depend on target display and third-party transcoders (skills inventory 3.6, 4.5).
- Readability at 25% preview size and visual legibility over real footage: perceptual judgment on rendered pixels (skills inventory 2.9, 3.6).
- Visual taste and whether a graphic genuinely explains its sentence: semantic/aesthetic judgment ("a passing check says nothing about how it looks", skills inventory 1.3 stage 10, 3.2).
- Eye contact, facial expression, motion blur, and preserving hands entering the frame: require video understanding / hand tracking (skills inventory 1.3 stage 8, 3.1).
- Perceptual mouth-to-word lip sync and sub-0.4 s one-frame pops: we measure audio-envelope alignment against the cut file, not visual lip motion (skills inventory 3.3, 3.6; engine inventory 4.5).
- Cutout matte defects (halos, specks, leftover background, flattened hair, orange/grey skin, crushed blacks): cutout looks are deferred and defects require matte-aware visual inspection (skills inventory 3.6, 4.5).
- Rendered text sizes (28 px floor, 56 px body, 34 px small caps) and pixel-level occlusion of eyes/mouth/chin by actual glyphs or cards: `EditPlan` carries no pixel boxes, font metrics, or layout coordinates; these belong in the renderer.
- Factual accuracy, primary-source verification, and privacy blurring: semantic/editorial checks owned by Studio's independent reviewer (skills inventory 3.4).
- Hinglish spelling naturalness, WhatsApp feel, and keeping rhythm fillers: owned by the romaniser (`hinglish/`) and its fixture suite (skills inventory 3.3).
- Upcoming-word opacity (~0.25), word-rise animation, and letter-spacing/font-size animation bans: renderer/component properties not represented in `EditPlan` (skills inventory 3.3, 6.4).
- One idea per beat, setup/payoff visual mirroring, and single-accent harmony: creative/editorial judgment (skills inventory 1.3 stage 8, 3.2, 6.4).
- Canonical platform safe-zone rectangle: kinoedits documents give no unified numeric top/bottom/left/right safe rectangle (skills inventory 1.3 stage 8, 6.4).
- Counter/bar completion on the final frame and absence of cookie banners/nav in proof inserts: require rendered-frame inspection (skills inventory 3.1, 3.4, 4.5).

## `freezedetect` tuning

`freezedetect` noise tolerance: `0.001` (about -60 dB, FFmpeg's default). Tuned on a real talking head: a 98 s phone clip of a seated speaker gave no frozen stretch at `0.001`. A synthetic still speaker whose only motion is a 200x80 px "mouth" moving 20 px at 4 Hz also passes at `0.001` but is flagged at `0.003`, so do not raise it.

## Finishing run

### `pnpm check`

Command: `pnpm check` (exit code 1).

- `eslint .`: passed.
- `pnpm -r --no-bail typecheck`: all 10 packages passed.
- `vitest run`: `Test Files  2 failed | 116 passed (118)`, `Tests  3 failed | 2294 passed | 3 expected fail (2300)`. All 3 failures are outside owned files and failed because the sandbox returned `EPERM` instead of `ECONNREFUSED` when probing `127.0.0.1:1`:
  - `apps/cli/src/commands/run-day.test.ts` — `warns once about mixed storage and refuses a closed port before approving anything`: `AssertionError: expected 'connect EPERM 127.0.0.1:1 - Local (0.0.0.0:0)' to match /object store.*127\.0\.0\.1:1.*pnpm stack:up.*S3_ENDPOINT.*ECONNREFUSED/`
  - `apps/cli/src/commands/run-day.test.ts` — `checks Postgres at startup without exposing the connection credentials`: `AssertionError: expected [Function] to throw error matching /database at 127\.0\.0\.1:1.*pnpm stack:up.*DATABASE_URL.*ECONNREFUSED/ but got 'connect EPERM 127.0.0.1:1 - Local (0.0.0.0:0)'`
  - `packages/workflows/src/review/review.test.ts` — `holds with the store address and cause when packaging exhausts thumbnail upload retries`: `AssertionError: expected 'Packaging failed after retries. connect EPERM 127.0.0.1:1 - Local (0.0.0.0:0)' to match /Packaging failed after retries\. Cannot reach object store at 127\.0\.0\.1:1.*ECONNREFUSED/`

### `reel-a-minimal.mp4` check (read in place)

Command: `pnpm exec tsx .studio/runs/k5/kit-reel.mts` (run outside the sandbox because `/Users/apple/Developer/video-studio/Edited-video/styles/reel-a-minimal.mp4` is outside the workspace; sandboxed attempt failed with `Operation not permitted`).

Measured signals (via `scanSignals`, `.studio/runs/k5/measure-kit.mts`):

- Integrated loudness: `-17.6 LUFS` (loudness range `4 LU`)
- True peak: `-3.0 dBFS` (passed `<= -1.0 dBFS`)
- Black stretches: none (`[]`)
- Format, resolution, constant 30 fps, audio format, and A/V sync: all passed (no findings).

Report findings (`passed: false`):

1. `render_loudness` (fail, `atMs: null`): `Integrated loudness is -17.6 LUFS (wanted -15 to -13 LUFS around -14 LUFS).`
2. `render_frozen_stretch` (fail, `atMs: 19167`): `Frozen stretch of 1.43 s from 19.17 s to 20.60 s (maximum 0.4 s, noise=0.001).`
3. `render_frozen_stretch` (fail, `atMs: 20600`): `Frozen stretch of 0.63 s from 20.60 s to 21.23 s (maximum 0.4 s, noise=0.001).`
4. `render_frozen_stretch` (fail, `atMs: 21300`): `Frozen stretch of 0.60 s from 21.30 s to 21.90 s (maximum 0.4 s, noise=0.001).`

Contact sheet: `.studio/runs/k5/reel-a-minimal-sheet.jpg`, `256305` bytes, `24` frames (`8x3`), covering `0` ms to `31750` ms of a `32000` ms clip.

Visual inspection of the three frozen stretches: all three are the same held black designed title card (`"DEVELOPER."`), split only where the small bottom caption line changes:

- `19.17–20.60 s` (1.43 s): held `"DEVELOPER."` card with caption `"hai, wo developers"` (contact sheet tile 15 at `19326` ms).
- `20.60–21.23 s` (0.63 s): held `"DEVELOPER."` card with caption `"kyun the,"` (contact sheet tile 16 at `20707` ms).
- `21.30–21.90 s` (0.60 s): held `"DEVELOPER."` card with caption `"kyunki wo sochte the,"` (extracted frame `.studio/runs/k5/frame-21.5s.jpg` at `21.5` s).

No threshold was changed because of this run.

## Contract notes

- `Cutaway` in `footage.ts` has no screen box, so "no card covers the face in the first 3 s" is checked as "no card at all in the first 3 s while the framing has a face". This is stricter than the kit's rule. A screen region on `Cutaway`, or a per-look layout table, would let the check test the real overlap.
- `footage.ts` has a seam type for `checkPlan` (`CheckPlan`) but none for `checkRender`. Its signature, `checkRender({ file, plan, cutFile, aspect? }): Promise<CraftReport>`, lives only in `packages/media/src/reel-qa/check-render.ts`. `SoundCue` also has no loudness class, so "loud" is decided here as gain above -18 dB and not `click_soft` or `tick`.

## What was not checked

- I did not listen to any audio.
- I did not check text sizes, face occlusion by real pixels, or readability at 25 % size.
- `checkRender` was not run on a real Studio render, because k4's renderer is not finished.
