# k4 reel kit report

## Steps

| Step | Status | Evidence |
| --- | --- | --- |
| 1 | done | `pnpm --filter @studio/render typecheck` exited 0 (no `error TS`); `pnpm exec eslint packages/render/test/reel` printed no errors. |
| 2 | done | `pnpm exec vitest run packages/render/test/reel/reel.test.ts` -> `Tests  16 passed (16)`. |
| 3 | done | `pnpm exec eslint packages/render/src/reel` printed no errors; `reel.test.ts` -> `Tests  17 passed (17)`. |
| 4 | done | `reel.test.ts` -> `Tests  20 passed (20)`; `typecheck` exited 0; `grep -n lucide packages/render/src/reel/icon.tsx` printed nothing. |
| 5 | done | `grep -n "useCurrentFrame\|useVideoConfig" ...` printed nothing; removed `applyCamera={false}` from `editorial.tsx`; `reel.test.ts` -> `Tests  21 passed (21)`. |
| 6 | done | Added grading overlay / no-filter test; `reel.test.ts` -> `Tests  22 passed (22)`. |
| 7 | done | Aligned `editorial.tsx` recipe values and verified no character-count width math; added narrow-box floor test; `reel.test.ts` -> `Tests  23 passed (23)`. |
| 8 | done | Verified `composition.tsx` and `Root.tsx`; added metadata, invalid-aspect and beat-range tiling tests; `reel.test.ts` -> `Tests  26 passed (26)`. |
| 9 | done | Verified `driver/reel.ts` and `reel/worker.ts`; added fake-renderer beat-job test; `reel.test.ts` -> `Tests  27 passed (27)`. |
| 10 | done | `REMOTION_BROWSER_EXECUTABLE=.../chrome-headless-shell pnpm exec vitest run --config packages/render/vitest.render.config.ts packages/render/test/reel/reel.render.ts` -> `Tests  1 passed (1)` in `71.73s` (ran with `BypassSandbox: true` for Chrome DevTools loopback port). |
| 11 | done | `compare-reel.ts` exited 0 (minimal `18.82s`, editorial `18.56s`); `packages/render/docs/reel/sheet.jpg` is `82268` bytes (< 400 kB); inspected both `.studio/proofs/reel/compare-*.jpg` sheets. `git status` cannot run in this sandbox (`fatal: gitfile does not point to a valid repository`). |
| 12 | done | Verified added lines in `Root.tsx`, `src/index.ts`, `package.json`, and `ReelIcon` export in `src/reel/index.ts` directly (did not modify those shared files). `git diff main ...` cannot run in this sandbox (`fatal: gitfile does not point to a valid repository`). |

## Final `pnpm check`

- First run found 1 lint error in `packages/render/test/reel/reel.test.ts:294` (`@typescript-eslint/no-unnecessary-type-assertion` on `ICONS.coin.paths[0]!`). Removed `!`.
- Second run passed `== lint` (0 errors, 0 warnings), passed `== typecheck` across all 9 workspace packages, and passed `115/117` test files (`2287 passed`, `3 expected fail`, including all `27` tests in `reel.test.ts`).
- Unrelated sandbox failure (not fixed): `apps/cli/src/commands/run-day.test.ts` (2 tests) and `packages/workflows/src/review/review.test.ts` (1 test) failed with `connect EPERM 127.0.0.1:1` where those tests expect `ECONNREFUSED` from a closed loopback port.

## Changes made (file by file)

- `packages/render/test/reel/fixtures.ts`: parsed `makeWordByWordCaptionTrack()` through `CaptionTrack.parse(...)` so groups carry branded `CutMs` values and required `keyWords`.
- `packages/render/test/reel/reel.test.ts`: loaded `renderToStaticMarkup` via `createRequire` (matching `icons.test.tsx`); wrapped cutaway literals in `Cutaway.parse(...)`; moved invalid `data` look assertion out of the checkpoint test into a valid `data`-look test; added tests for editorial layout selection, shared icons, editorial camera moves, minimal grading overlay without footage filters, narrow-box 56 px caption floor, `reelMetadata`, aspect validation, beat-range tiling, and fake-renderer beat jobs; removed unnecessary `!` on `ICONS.coin.paths[0]`.
- `packages/render/src/reel/editorial.tsx`: replaced the broken `foundLarge` layout loop so the largest fitting layout differing from `prevLayout` is chosen (stopping at `>= 74` px); removed `applyCamera={false}` on the main `FootageLayer`; aligned recipe values (`borderRadius: 28`, card move `500` ms, marker sweep `220` ms, card tilt clamped to `[-4, 4]`).
- `packages/render/src/reel/icon.tsx`: replaced the `lucide-react` fallback with `Icon`, `ICONS`, and `type IconName` from `../remotion/icons`; unknown names return `null`; `drawProgress < 1` maps to `drawOn={{ frame: Math.round(clamped * 100), durationFrames: 100 }}`.
- `packages/render/src/reel/worker.ts`: formatted non-`Error` worker failures with `util.inspect(err, { depth: 4 })` instead of `String(err)` after a sandbox `ErrorEvent` previously surfaced as `Error: [object Object]`.
- `packages/render/docs/reel/sheet.jpg`: synthetic-only contact sheet (`82268` bytes).
- `docs/reports/k4-reel-kit.md`: this report.

Contracts/schemas changed: none. Shared files (`Root.tsx`, `src/index.ts`, `package.json`) untouched.

## Remotion pages relied on

- https://www.remotion.dev/docs/offthreadvideo
- https://www.remotion.dev/docs/staticfile
- https://www.remotion.dev/docs/calculate-metadata
- https://www.remotion.dev/docs/renderer/render-media
- https://www.remotion.dev/docs/renderer/select-composition
- https://www.remotion.dev/docs/renderer/open-browser

## Font substitutions (`REEL_FONT_SUBSTITUTIONS`)

From `packages/render/src/reel/fonts.ts` (all bundled in `packages/render/src/fonts/families.ts`, zero network fetches):

| Recipe family | Bundled substitute | Note |
| --- | --- | --- |
| `Inter Tight` | `Inter` | weights 400/800; weight 300 snaps to bundled 400 |
| `Instrument Serif Italic` | `Newsreader` | weight 400 with CSS `font-style: italic` (no italic TTF bundled) |
| `Figtree` | `Poppins` | exact weights 500 and 600 |
| `Geist Mono` | `JetBrains Mono` | exact weight 500 |
| `Caveat` | `Bricolage Grotesque` | weight 800; no handwritten/script face is bundled |
| `Anton` | `Teko` | weight 700; tall condensed display |

## Grading decision

No CSS `filter` is applied to the footage element. The `minimal` warm dark grade is drawn as gradient overlay `div`s above the footage (`radial-gradient(86% 62% at 50% 42%, rgba(20,10,2,0) 46%, rgba(20,10,2,0.62) 100%)` plus the dark linear wash and warm tint). This matches the kit's rule against filters on footage and avoids per-frame Chromium filter overhead and cross-machine filter variance. `filter: blur(...)` is used only on the `minimal` emphasis text entrance (not footage). Locked by the unit test `"minimal grades with overlays and never filters the footage"`.

## Render time per second of output

- Step 10 (`reel.render.ts`, `chrome-headless-shell`): `71.73s` total.
  - Using the guide's formula (`71.73 / (2 * 8)`): **`4.48 s/s`**, including bundling (and note the test actually runs 3 full 8 s renders: `min-a`, `min-b`, and `editorial`, plus FFmpeg frame extraction and `framemd5` checks).
  - Dividing by all 24 s of video rendered in the test (`71.73 / 24`): **`2.99 s/s`**, including 3× bundling.
- Step 11 (`compare-reel.ts`, `chrome-headless-shell`, includes bundling):
  - `minimal`: `8.00s` in `18.82s` (**`2.35 s/s`**)
  - `editorial`: `8.00s` in `18.56s` (**`2.32 s/s`**)

### Determinism finding (browser executable)

- Without `REMOTION_BROWSER_EXECUTABLE`, `worker.ts` fell back to `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` (GPU enabled; `disable-gpu` is only added for `chrome-headless-shell`). That run passed all visual assertions but took `113.57s` and failed `framemd5` equality between `min-a` and `min-b` (`162/240` frames differed, `maxDiff=36..64`, `psnr_avg` 46–55 dB on Beats 1/3/4 while Beat 2 frames 54–124 matched bit-for-bit). Re-encoding `min-a/reel.mp4` twice with FFmpeg `libx264` was identical, confirming the divergence came from browser rendering rather than FFmpeg.
- With `REMOTION_BROWSER_EXECUTABLE` set to the local `chrome-headless-shell` (`single-process` + `disable-gpu`), `reel.render.ts` passed completely in `71.73s` with all 240/240 frames matching bit-for-bit.

## Comparison sheets (Step 11)

- Synthetic-only sheet committed in working tree: `packages/render/docs/reel/sheet.jpg` (`82268` bytes).
- Side-by-side sheets written only to git-ignored `.studio/proofs/reel/` (`compare-minimal.jpg`, `compare-editorial.jpg`).

### `minimal` (`compare-minimal.jpg`)

- Warm dark vignette, black stat cutaway, white lowercase phrasing, large emphasis word (`jaante`, `sach`), and alternating left/right placement match the kit's visual structure.
- Row 1 (`5%`) and Row 4 (`96%`) differ because the synthetic clip is `testsrc2` with a drawn face box (including `testsrc2`'s own grey rectangle in the lower-left at frame 230) rather than a real speaker, and `Inter 400` is slightly wider and heavier than `Inter Tight 300/400` (meant).
- Row 1 left-aligns `kya aap / jaante / hain` per the recipe's 64 px left inset while the kit frame centers `sawaal / hai your ai`; Row 4 right-aligns `yahi / sach / hai` to alternate sides (meant).
- Row 2 (`30%`, 2.4 s) shows the grey `#d7d7da` `list` cutaway right before the first item card rises (word `speed` starts at 2.6 s), whereas the kit frame at 30% is its green-grid `question` polaroid cutaway (different beat order/timing, meant).
- Row 3 (`65%`, 5.2 s) matches the black cutaway layout closely (`39 LAKH` mid-count-up before settling to `40 LAKH`, vs `DEVELOPER.`); `Teko 700` is slightly wider than `Anton` and the bottom caption stays left-aligned rather than centered (font substitution meant).

### `editorial` (`compare-editorial.jpg`)

- Cream vignetted page (`#f6f1e7`), mono header strip with hairline rule and `01..04` counter, thin coral footer progress bar, rounded tilted footage card (`28 px` radius, drop shadow) moving per beat, coral italic emphasis with SVG ring/underline, and yellow marker sweep (`#f5cf6b` on `AI`) match the kit closely.
- Inside the `430×560` tilted card, black vertical pillar bars appear on the left and right of `testsrc2` because `videoCropStyle` sizes the `<OffthreadVideo>` box to `430/cropW × 560/cropH` (ratio `0.768`) while the 9:16 synthetic clip inside renders with default `object-fit: contain` (not changed in this task because `footage.ts` was outside the guided edits; worth noting as a follow-up).
- Font substitutions (`Inter 800` vs `Inter Tight 800`, synthesized italic `Newsreader` vs `Instrument Serif Italic`, `Poppins 600` vs `Figtree 500`, `JetBrains Mono` vs `Geist Mono`) make headline lines slightly wider and less condensed than the kit (meant).
- Row 1 and Row 2 catch the beat early while only spoken words so far have entered (`kya aap`, `do cheezein`), and header labels read `B1`/`B4` when a beat has no `concepts[0].name` (comes from fixture beat data, meant).
- Row 4's coral SVG ring grazes the outer edges of `sach` slightly more tightly than the kit's ring around `kitne`, with readable contrast.

## Recipe check (Step 7)

| Where | Target value | Result |
| --- | --- | --- |
| `caption-layer.tsx` `MIN_BODY_CAPTION_PX` | `56` | matched (`56`) |
| `minimal.tsx` phrase caption size | `58` px, Inter 400, lowercase, white, letter spacing `-0.035em` | matched |
| `minimal.tsx` emphasis word | Inter, 88–180 px via `fitSingleLine`, letter spacing `-0.05em`, opacity + `blur(14px)` over `260` ms | matched |
| `minimal.tsx` emphasis layout | `64` px left, `152` px right, top `1396` px, ordinary captions hidden while emphasis shows | matched |
| `minimal.tsx` vignette | `radial-gradient(86% 62% at 50% 42%, ...)` with `rgba(20,10,2,...)` | matched |
| `editorial.tsx` page | background `#f6f1e7`, ink `#1a1613`, coral `#d9694a`, marker `#f5cf6b` | matched (`#c2553a` darker coral used on italic emphasis text, `#d9694a` on SVG stroke and progress bar) |
| `editorial.tsx` card | ~`430 x 560` px, radius `28` px, tilt `-4` to `+4` deg | changed `borderRadius` from `30` to `28`; clamped `rot` from possible `5` deg to `[-4, 4]` |
| `editorial.tsx` word entrance | opacity 0→1 and y 18→0 px over `180` ms, ease out cubic | matched |
| `editorial.tsx` marker sweep | scaleX 0→1 over `220` ms | changed duration from `240` to `220` ms (uses horizontal `backgroundSize` 0→100% wipe on the highlight gradient) |
| `editorial.tsx` card move | `500` ms, ease in-out cubic, once per sentence | changed duration from `520` to `500` ms |
| `editorial.tsx` type sizes | `120` down to `56` px (`SIZES`) | matched |
| `caption-layer.tsx` word light-up | `160` ms; upcoming words opacity ~`0.25` | matched (`0.25 + 0.75 * entry.lit`, `/ 160`) |

Character-counting check: `grep -n "\.length \*\|length\*" packages/render/src/reel/*.ts*` returned only 4 line-count × line-height multiplications (`caption-layer.tsx:217`, `editorial.tsx:96`, `minimal.tsx:88`, `minimal.tsx:90`). No width estimate counts characters.

## Not checked / limitations

- `git status` and `git diff main -- packages/render/src/remotion/Root.tsx packages/render/src/index.ts packages/render/package.json` could not run inside this sandbox (`fatal: gitfile does not point to a valid repository: /Users/apple/Developer/Next Startup/piepline-wt/k4-reel-kit/.git`). Shared files were read directly and left unmodified; `.gitignore` contains `.studio/`. The lead should run `git status` and `git diff main -- packages/render/src/remotion/Root.tsx packages/render/src/index.ts packages/render/package.json | grep '^-[^-]'` from outside the sandbox.
- `pnpm check` was run inside the sandbox; the 3 `connect EPERM 127.0.0.1:1` failures in `run-day.test.ts` and `review.test.ts` were not re-run outside the sandbox since those files are outside this unit.
- `packages/render/src/reel/footage.ts` was not changed, so the `editorial` card still shows black sidebars inside `430×560` when fed a 9:16 crop.
- `packages/render/src/reel/worker.ts` was not changed to force `disable-gpu` for full Google Chrome; deterministic rendering was verified with `chrome-headless-shell`.
- `reel.render.ts` was not re-run after removing the unused `!` in `reel.test.ts:294` because no source file changed after Step 10.
