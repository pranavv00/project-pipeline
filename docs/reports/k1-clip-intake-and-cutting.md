# k1 clip intake and cutting report

## Steps 1 to 12

1. **Record starting state:** `done` — `Tests  13 passed (13)` (`Duration  6.19s`), `@studio/media` typecheck passed (`$ tsc --noEmit -p .`), eslint printed nothing.
2. **Read before you write:** `done` — read the brief, `docs/guide/footage.md`, `packages/core/src/footage.ts`, `packages/media/src/ffmpeg/run.ts`, `packages/media/src/ffmpeg/probe.ts`, all files under `packages/media/src/footage/`, `packages/media/test/footage/footage.test.ts`, and `docs/research/kinoedits-engine-inventory.md` lines 135–160, 383–393, 1177–1187.
3. **Pin the rotation convention in a comment:** `done` — added the 3-line anticlockwise rotation comment above `const rotation =` in [intake.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/src/footage/intake.ts#L125-L128); typecheck passed, `13 passed (13)`.
4. **Test HEVC 10-bit HLG portrait MOV and full-range (`yuvj420p`):** `done` — added both tests in [footage.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/test/footage/footage.test.ts#L261-L334); `15 passed (15)`.
5. **Give long FFmpeg runs a time limit that fits the clip:** `done` — created [process.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/src/footage/process.ts) exporting `processLimitMs` and `ffmpegOver`, updated the 4 whole-clip calls in [intake.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/src/footage/intake.ts), [plan.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/src/footage/plan.ts), and [render.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/src/footage/render.ts), and added the `processLimitMs` test. Note: guarding `Number.isFinite(clipMs)` in `processLimitMs` was added because `say -o` inside the sandbox produced a 4096-byte header-only AIFF (`Duration: N/A`, `probe().durationMs === NaN`), which threw `RangeError: The value of "timeout" is out of range` in `execFile`; with the guard it falls back to the 120 000 ms floor (`16 passed (16)`, typecheck and lint clean).
6. **Test silence detection on a clip with known silences:** `done` — added `"finds silences where the tone stops"` in [footage.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/test/footage/footage.test.ts); `17 passed (17)`.
7. **Test the cut list's edges:** `done` — added `"removes leading and trailing silence to the clip edges, keeping padding on the speech side"` and `"refuses an operator drop outside the clip"` in [footage.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/test/footage/footage.test.ts); `19 passed (19)`.
8. **Test the cut file's sound and a cut file that is too short:** `done` — added `"writes 48 kHz stereo AAC of the list's length and refuses a trimmed cut file"` in [footage.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/test/footage/footage.test.ts); `20 passed (20)`.
9. **Test framing of a portrait clip for 16:9:** `done` — added `"frames a portrait clip for 16:9 inside the frame"` in [footage.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/test/footage/footage.test.ts); `21 passed (21)`.
10. **Test that a still speaker with small jitter gives one key:** `done` — added `"holds one key for a speaker who barely moves"` in [footage.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/test/footage/footage.test.ts); `22 passed (22)`.
11. **Confirm the exports k6 depends on:** `done` — [packages/media/src/footage/index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/src/footage/index.ts) exports exactly `inspectClip`, `normaliseClip`, `detectSilences`, `planCut`, `REEL_SETTINGS`, `type CutInput`, `type Interval`, `renderCut`, `verifyCut`, `frameSpeaker` (nothing from `process.ts`); [packages/media/src/index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/src/index.ts) has the single line `export * from "./footage";`; typecheck passed. (`git diff main -- packages/media/src/index.ts` failed in the sandbox with `fatal: gitfile does not point to a valid repository: /Users/apple/Developer/Next Startup/piepline-wt/k1-clip-intake-and-cutting/.git`.)
12. **Write the script for the one real run:** `done` — created [live.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/test/footage/live.ts). Generating the selftest `say` audio required running outside the sandbox (inside the sandbox `say` wrote a 4096-byte empty AIFF, whereas outside it wrote 202,132 bytes); muxing and `live.ts` then ran inside the sandbox and exited 0 (`kept 4.50 s, removed 0.00 s, joins 0`, `verified {"outputSha256":"7d7632a435dc9c8d30ea3fe079ebc6082e7c0427571f7bf767317521fd7c883c","outputDurationMs":4500,"maxJoinErrorMs":0}`, `cut file 2.6 MB, 4.7 Mbit/s`, `framing 9:16: detector motion, confidence 0.30, keys 1, face found in 0`, `framing 16:9: detector motion, confidence 0.30, keys 16, face found in 0`). Typecheck and eslint on `packages/media/test/footage` passed. `.studio/` is present in `.gitignore`; `git status` could not run in the sandbox.

## Test results

- `pnpm exec vitest run packages/media/test/footage` (Step 10): `Test Files  1 passed (1)` / `Tests  22 passed (22)` / `Duration  9.94s (tests 99%, import 1%)`.
- `pnpm check` (run once): `== lint` passed (`eslint .`), `== typecheck` passed across all packages, `== test` finished with `Test Files  2 failed | 115 passed (117)` / `Tests  3 failed | 2282 passed | 3 expected fail (2288)` / `Duration  160.10s (tests 93%, import 6%, transform 1%)`, last line: `[ELIFECYCLE] Command failed with exit code 1.`.
  - All 3 failures are outside k1's files (`apps/cli/src/commands/run-day.test.ts` × 2, `packages/workflows/src/review/review.test.ts` × 1) and failed again identically when re-run alone (`Test Files  2 failed (2)` / `Tests  3 failed | 27 passed (30)`) because the sandbox blocks loopback sockets with `connect EPERM 127.0.0.1:1 - Local (0.0.0.0:0)` where the tests expect `ECONNREFUSED`. Not touched.

## Filters and FFmpeg build

FFmpeg version on this machine: `ffmpeg version 9.1` (Homebrew `/opt/homebrew/Cellar/ffmpeg/9.1`).

- **Rotation:** FFmpeg's automatic display-matrix rotation on decode.
- **Variable frame rate:** `fps=30:start_time=0`, then `tpad=stop_mode=clone:stop=-1` to hold the last frame.
- **HDR (HLG and PQ):** `scale=in_color_matrix=bt2020:in_primaries=bt2020:out_transfer=linear:out_primaries=bt709`, `format=gbrpf32le`, `tonemap=hable:peak=10`, then `scale` back with `in_transfer=linear:out_range=tv:out_color_matrix=bt709:out_primaries=bt709:out_transfer=bt709`.
- **Full range (`yuvj420p`):** `scale` with `out_range=tv` (plus `out_color_matrix=bt709:out_primaries=bt709:out_transfer=bt709`, `setsar=1`, `format=yuv420p`).
- **Audio:** `aresample=48000:async=1:first_pts=0,apad`, stereo AAC (`-ac 2 -ar 48000 -b:a 256k`).
- **Voice chain in `renderCut`:** `highpass=f=75`, `afftdn=nr=10:nf=-45`, `acompressor=threshold=-20dB:ratio=3:attack=8:release=120:makeup=2` (no `loudnorm`; loudness is set by the final mix).
- **Cut file encoding:** `libx264 -qp 0` (lossless picture so `framemd5` digests match the normalised clip frame-for-frame; stream profile is High 4:4:4 Predictive, decoded by Remotion's `<OffthreadVideo>` rather than a browser `<video>` element).
- **Lacked by this FFmpeg build:** `zscale` (no zimg) and `libplacebo`. Verified present: `acompressor`, `afade`, `afftdn`, `atrim`, `highpass`, `silencedetect`, `fps`, `scale`, `select`, `setpts`, `tonemap`, `tpad`.

## Cut settings

Kept the kit's reel settings: −32 dB silence threshold, 450 ms minimum silence, 120 ms padding each side of speech, 250 ms minimum kept stretch (`REEL_SETTINGS` in [plan.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/src/footage/plan.ts)). The one change from the kit is the join: the kit used a 60 ms dissolve (2 frames), whereas the contract has hard cuts only, so each kept range gets an 8 ms audio fade in and out (`joinFadeMs: 8`) — a quarter of a frame, long enough to stop a click and too short to hear.

## Framing detector

Shipped the model-free detector in [framing.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/src/footage/framing.ts): skin-coloured regions in YUV with two darker eye patches, scored by lower-face change during audible intervals, falling back to the kit's motion centroid and then to the centre. No model file, no network, no new npm dependency. Failures: a face in strong coloured light, a face turned side-on (no two eye patches), or a skin-coloured background can be missed or mistaken; then the motion fallback frames whatever moves most.

## Real run on the operator's raw clip

Command (ran outside the sandbox after sandboxed run failed with `refused: unreadable` on `/Users/apple/Developer/video-studio`):

```text
node --import tsx packages/media/test/footage/live.ts /Users/apple/Developer/video-studio/raw/372BF319-684A-43E1-9BF1-0E99DE9A123E.MP4 .studio/runs/k1-raw
```

Verbatim output (total wall time: 1m38s; `live.ts` does not print separate timings for probe, silence detection, or framing, so those accounted for the remaining ~16 s):

```text
probe {"container":"mov","videoCodec":"h264","audioCodec":"aac","codedWidth":1080,"codedHeight":1920,"rotation":0,"width":1080,"height":1920,"durationMs":98133,"frameRate":{"average":30,"variable":false},"pixelFormat":"yuvj420p","transfer":"sdr","bitDepth":8,"audio":{"sampleRate":44100,"channels":2},"sizeBytes":155981133}
normalised {"storageKey":"/Users/apple/Developer/Next Startup/piepline-wt/k1-clip-intake-and-cutting/.studio/runs/k1-raw/normalised.mp4","sha256":"b09d599a30d370091075b6a25a1615608e63596db79a3aaaba1e41733c4e8caa","width":1080,"height":1920,"fps":30,"durationMs":98133} in 22.88 s
cut rendered and verified in 59.23 s
kept 98.13 s, removed 0.00 s, joins 0
  removed as silence: 0 ranges, 0.00 s
  removed as short_fragment: 0 ranges, 0.00 s
  removed as operator_drop: 0 ranges, 0.00 s
verified {"outputSha256":"1d657f53b3a83ddf0972dfd1c4cf739e8b32a0957259a787d6c95b4ac1b6b5e0","outputDurationMs":98133,"maxJoinErrorMs":0}
cut file 1603.2 MB, 130.7 Mbit/s
framing 9:16: detector face, confidence 0.12, keys 1, face found in 1
framing 16:9: detector face, confidence 0.12, keys 19, face found in 19
```

- Kept: 98.13 s; removed: 0.00 s (`silence`: 0 ranges / 0.00 s, `short_fragment`: 0 ranges / 0.00 s, `operator_drop`: 0 ranges / 0.00 s); joins: 0.
- Cut file size and bit rate: 1603.2 MB, 130.7 Mbit/s (note: substantially larger than the ~26 Mbit/s synthetic test-pattern figure).
- Stage timings: normalise 22.88 s, cut render + verify 59.23 s, total command duration 1m38s (remaining ~16 s covers probe, silence detection, and both framing passes).
- Framing: 9:16 `detector face`, confidence `0.12`, `1` key (`face found in 1`); 16:9 `detector face`, confidence `0.12`, `19` keys (`face found in 19`).

## Contract notes

- `ClipProbe.rotation` in [packages/core/src/footage.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/core/src/footage.ts) does not specify clockwise or anticlockwise; this unit stores ffprobe's anticlockwise display-matrix value made positive (`-90` becomes `270`).
- `NormalisedClip.storageKey` holds a local file path until k6 stores the file in object storage.
- Pre-existing issue noted in [plan.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/k1-clip-intake-and-cutting/packages/media/src/footage/plan.ts): when `probe(file).durationMs` is `NaN` (observed on the 4096-byte empty AIFF `say` wrote inside the sandbox), `audible(NaN, ranges) < 1000` evaluates to `false`, so `detectSilences` returns `[]` instead of refusing `no_speech`. Left unchanged per the guide; `processLimitMs` guards non-finite input.

## What I did not check

- A real 10-minute clip (the time limit in `process.ts` is computed as 2 520 000 ms, not measured).
- A clip with two real people.
- A clip filmed in coloured light.
- `git diff` and `git status` (git cannot access the worktree repository metadata inside the sandbox).
- `accepts macOS speech` outside the sandbox (inside the sandbox `say` emitted a 4096-byte empty AIFF, so that test only verified the `NaN` path there; real `say` output was verified via `live.ts` in Step 12).
