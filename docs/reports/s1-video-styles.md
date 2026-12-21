# s1-video-styles: finished by the lead after the worker ran out of credits (2026-12-21)

The continuation worker (Astra 6.3) stopped at about 06:12 IST when the Codex workspace ran out of credits. It had finished its changes and was on its final check, and it wrote no final message. The lead then ran pnpm check in the worktree: 90 files, 1589 passed, 8 expected failures. What follows are the worker's own progress notes from its log, in order. They are its account, not the lead's.

- I’ll read the common rules and worker instructions first, then compare the checkpoint report with the merged branch and the proof files on disk.
- The checkpoint has all 20 preview MP4s. I’ll check their frames and build the five sheets from those renders. The first 12 pairs of simultaneous production renders finished without the reported navigation error, though I did see two bundlers collide while writing Webpack’s cache. I’ll test browser navigation separately.
- I opened the five sheets, the font specimens and six sampled frames from each of the 20 videos. Policy to Wallet opens on “−₹0” while it waits for the spoken amount, and Minute in Code has the same problem with “−0%”. I’ll adjust the counters so they move from the start and still land on the spoken number. Paper Trail’s type specimen also needs more room at the bottom.
- I ran 92 pairs of production renders without a spontaneous navigation failure. Remotion can report “no response” when Chrome has delivered the document but its extra HTTP metadata arrives late. I’ll test that ordering deliberately with two real renders and check that the fix still preserves HTTP errors.
- The five sheets are 174–227 KB each. I checked the new Policy to Wallet opening in both shapes and confirmed the counter is already moving on frame zero. The timing tests pass in both languages, and all seven bundled licence files match the pinned Google Fonts originals byte for byte. The preview videos are rendering one at a time.
- I’ve added 95 browser-rendered stress cases, covering every component in every look with long Hindi text in portrait. I also changed two covers so Minute in Code shows its code diff and Policy to Wallet shows the worked bill. The bill now freezes after the total lands, so a thumbnail can’t capture an intermediate amount.
- Thirteen of the 20 fresh previews have finished. I’ve reviewed the new frames for Policy to Wallet, Minute in Code and One-Chart Proof. The chart counter now holds its last digit for the spoken beat. I’ll run the concurrency test after the remaining exports so the test pair is the only overlap I create.
- All 20 exports finished. The two-render test reproduced the owner’s exact error on localhost port 3003 when I delayed Chrome’s extra headers. It also showed that Remotion lost a genuine 404 under the same timing. I’ll apply the fix to the pinned renderer dependency and rerun both cases, leaving the other worker’s driver untouched.
- The patched renderer passed all three regression tests. Concurrent stills finished with delayed headers, the 404 stayed visible, and two production workers wrote separate MP4s. I also verified all 20 preview files with FFprobe and reviewed their 120 sampled frames. I’ll run the full render suite and the single root check next.
- The render suite has written all 95 stress stills, 38 style scenes and covers, and 76 component samples. I inspected the dense Hindi bar chart at a larger size and checked the revised bill covers. All four covers show the settled ₹28,475 total. The largest changed file is the 272 KB lockfile.

---

# s1-video-styles: work log

Worker: Studio motion designer, worktree `piepline-wt/s1-video-styles` (branch `wt/s1-video-styles`). Nothing has been committed or pushed.

The final report goes at the top of this file when the work is done. Below it is the running log, newest entries last.

---

## Log

### 2026-12-21: reading and a first look

- Read the brief (`docs/briefs/s1-video-styles.md`), the common rules, BRIEF.md, PROGRESS.md, `docs/research/video-styles.md`, `docs/research/fonts.md`, REEL-ANALYSIS 2B, all of the render source and tests, the core schemas and the seed.
- **Baseline look.** Rendered 60 stills of every component (the demo brand and the Hindi sample brand, 9:16 and 16:9). Also produced one real demo video, `f2923995-…`, about 48 s long. The frames are kept outside the repo, in the session temp folder.
- **Weaknesses found:**
  - frame 0 is blank, because the first scene fades in;
  - almost every scene is text only, and the headline repeats the caption;
  - 16:9 text is far too small;
  - glow plus grid on every frame reads as AI slop;
  - the caption is a small pill whose only highlight is an underline;
  - the phone mockup is empty;
  - comparison cards have large empty areas;
  - the "PR" initials medallion is filler;
  - captions show stray dashes;
  - one headline was cut off with "…".

### 2026-12-21: fonts

- **Sources.** Font files are the original TTFs from google/fonts at commit `ba5b6e57…`. I checked the licence for each family at the source: METADATA says `license: "OFL"`, and I read the OFL.txt copyright lines. Each family ships with its licence as `LICENSE`, and the sha256 of every file is recorded in `families.ts`.
- **Families added:**
  - IBM Plex Sans Devanagari 400–700
  - Khand 500–700
  - Poppins 400–800
  - Teko (variable font)
  - Space Grotesk (variable font)
  - Newsreader (variable font, optical size fixed at 36)
  - Tiro Devanagari Hindi 400
  - extra weights from fontsource: Inter 500/600/800 and IBM Plex Mono 400/600
- **Variable fonts:** each one is registered once per weight, and widths are measured per weight with fontkit.
- **Why these fonts:** they follow the ranking in `docs/research/fonts.md`. Each style gets its own type, and Latin and Devanagari weights match.
- **Tabular figures:** only Newsreader and Space Grotesk have a `tnum` feature. So for every font I put each digit in a slot as wide as the widest digit, which stops a counting number from jittering. Once a number lands, it switches back to the face's own spacing, because slotted digits looked gappy in Poppins.

### 2026-12-21: packages added (all versions pinned)

| Package | Licence | Why |
|---|---|---|
| `@remotion/transitions@4.0.550` | Remotion License, same as core | scene transitions |
| `@remotion/paths@4.0.550` | MIT | draws line charts on |
| `@remotion/noise@4.0.550` | MIT | slow background drift |
| `d3-shape@3.2.1` | ISC | smooth chart curves and areas |
| `lucide-react@1.94.0` | ISC | open icons for flow_chain and document_highlight |
| `@types/d3-shape` (dev) | — | type definitions |

### 2026-12-21: contracts changed in `@studio/core`

- **New components:** `flow_chain`, `worked_math`, `verdict_stamp`, `document_highlight`, plus `FLOW_ICONS` and the `FlowIcon` type.
- **New props on existing components:**
  - `headline_card.emphasis`, which must be copied exactly from the headline;
  - `bar_chart.note`;
  - `line_chart.annotation`;
  - `code_block.added`, `removed` and `variant`.
- **DesignTokens:**
  - `fonts.serif` and `fonts.devanagariDisplay`;
  - `motion.exitMs` and `motion.transitionMs`;
  - `captions.treatment` and `captions.activeWord`;
  - a new `look` object (background, grain, card, emphasis, uppercase headlines, progress bar, anchor). Every new field has a default, so old token files still parse.
- **`StyleSpec.look`:** names the look a style uses.
- **`ComponentInput` type:** props as written, before defaults are filled in.
- **Test:** the core test now expects 19 components.
- **Why a look per style:** the brief asks for five styles that each look clearly different. A brand's own tokens only change colour, so the look carries everything else (palette, type, motion, captions and the drawing grammar), and the brand adds only its name and handle.

### 2026-12-21: motion language and components

- **Motion (`motion.ts`):** shared timing for enter, hold and exit:
  - elements enter staggered, on each look's easing curve;
  - while a scene holds, it drifts very slightly;
  - before a hard cut, the scene exits over `exitMs`.
- **Numbers and charts:**
  - numbers count up and land when the voice says them (`spokenAt`, `countProgress`);
  - list items appear on their spoken words (`revealTimes`);
  - charts draw in a readable order: axes first, then context, then the hero last.
- **Opening scene:** it starts partway into its own entrance, so frame 0 already shows the hook. Its spoken lines are shifted by the same amount, so numbers still land on the voice.
- **Transitions:** use `@remotion/transitions` TransitionSeries, with our own push and panel-wipe presentations. Each outgoing scene is lengthened by the overlap, so scene starts still match the voice.
- **Captions:** four treatments (pill, band, outline, plain) and three ways to mark the word being spoken (colour, box, underline). They are larger, and set exactly as measured.
- **Safe area:** the 9:16 bottom margin went from 22% to 24%, because a Reels caption grows when it runs to two lines. The caption band is now 210 px.
- **Existing components reworked:**
  - band and marker headlines;
  - comparison stacks in 9:16, and cards are sized to their content;
  - the phone mockup has real UI content (status bar, cards);
  - the lower third is a name card (the medallion is gone);
  - the map outline draws itself in;
  - the code block has a syntax tokenizer (our own), diff marks, a terminal variant and typing;
  - the bar chart note sits under the hero bar;
  - the line chart has an annotation and an end label.
- **New component files:** `flow-chain.tsx`, `worked-math.tsx`, `verdict-stamp.tsx`, `document-highlight.tsx`.

### 2026-12-21: style looks, previews, covers

- **Looks:** `packages/render/looks/<style>.json` for `one-chart-proof`, `policy-to-wallet`, `myth-vs-ledger`, `minute-in-code` and `paper-trail`. Palettes and motion values come from the research.
- **New functions in `tokens.ts`:** `lookTokens(look, brand)` and `tokensForStyle(brandTokens, spec)`.
- **Production is not wired up.** `packages/workflows/src/production/activities.ts` still calls `loadTokens(brand.profile.designTokens)`. That file is not mine; the lead needs to switch it to `tokensForStyle`.
- **Demo tokens:**
  - Noto Sans Devanagari is replaced by IBM Plex Sans Devanagari, as the research recommends;
  - the look is written out in full, and captions use a pill with a boxed active word.
- **Scripted previews:** `src/style-previews.ts` holds one per look, in English and Hindi, from our own invented demo content. `stylePreview` plays it whenever the spec names a look, which is what the dashboard Styles screen calls.
- **Covers:** a new `Cover` composition (`src/remotion/cover.tsx`). It shows the series kicker, a 3–6 word headline, and a frozen miniature of the video's hero scene. In 9:16, everything that reads stays inside the centred 1080×1350 box, so it survives the Reels 3:4 and 4:5 crops.
- **Proof script:** `pnpm --filter @studio/render style-proof` writes, under `packages/render/docs/styles/<style>/`:
  - a still of every scene;
  - the covers;
  - the preview MP4s;
  - six frames taken from each MP4.

### 2026-12-21: first visual review (stills opened and looked at)

- **Component sheets:** demo and Hindi, both aspects.
- **Found and fixed:**
  - counters never reached 1 (they showed ₹1,239 instead of ₹1,240);
  - highlighter marks were broken between words;
  - comparison cards had empty space;
  - 16:9 type was too small in several components;
  - the bar chart note's connector crossed other bars;
  - the cover miniature came out blank (the composition was too short for the frozen frame);
  - the cover miniature showed empty platform margins (it is now cropped to the scene's area).
- **The five looks are clearly different from one another:**
  - light chart paper with Poppins;
  - forest green with Teko and a progress bar;
  - charcoal with black headline bands and a stamp;
  - a matte editor with Space Grotesk and mint;
  - archival paper with Newsreader and Tiro Devanagari, and a highlighter.

### 2026-12-21: worst-case tests (in progress)

- **What `layout.test.ts` checks now:**
  - every component and variant;
  - for both brands and every look;
  - in both scripts and both aspects;
  - that no text overflows or leaves the safe area;
  - that no text runs into the caption band;
  - that no two text blocks overlap. The overlap check is new and uses each block's measured ink box.
- **Test data:** the Hindi worst-case words are now heavy in conjuncts (राष्ट्रीय, प्रौद्योगिकी, स्वास्थ्य…).
- **First run:** 96 failures, all genuine. Fixes are under way:
  - worked_math: everything shrinks together;
  - comparison in 9:16: falls back to side by side when stacking cannot fit;
  - flow_chain: rows sized to their content;
  - line_chart legend: two columns in 9:16;
  - timeline, document excerpt and device mockup: more lines allowed and lower size floors;
  - caption size floors lowered.

### 2026-12-21: worst-case tests pass; fonts test tightened; styles seeded

- **Layout fixes:**
  - **worked_math:** shrinks as a whole.
  - **comparison:** a 9:16 pair that cannot fit stacked is set side by side.
  - **flow_chain:** 9:16 is one column that shrinks together; 16:9 labels may run to 3 lines.
  - **line_chart legend:** two to a row in 9:16.
  - **timeline:** 5 lines allowed in 16:9.
  - **device_mockup:** in 16:9 the phone is wider and does not repeat the headline.
  - **code_block:** the floor is 20 px in 16:9 for the pathological 300-character line.
  - **chart and list titles:** may take 3 lines in 9:16.
  - **phrase captions:** the size floor is 34 px in 9:16.
- **`layout.test.ts`:** 705 tests, all passing. They cover the demo and Hindi brands plus all 5 looks, in English and Hindi, in 9:16 and 16:9, for every component and variant. They check safe area, overflow, caption band and the new overlap rule, and a self-test proves the overlap check catches real overlaps.
- **Font test.** It now asks for the letters Hindi uses instead of the whole Devanagari block, and it also checks that the mono face has ₹. The reason: Plex Devanagari, Poppins and Teko leave out Vedic and Sanskrit-only signs, which no Hindi script line uses. Three letters are excluded from the check (ऩ, ऱ, ऴ) because they are Tamil and Marathi letters.
- **Real findings from the font test:**
  - JetBrains Mono, as bundled, has no ₹, so sample-hindi now uses IBM Plex Mono;
  - the one-chart-proof accent was 4.1:1 on its ground, so it was darkened to `#C2410C`, which passes 4.5:1.
- **Seed.** `packages/db/src/seed.ts` adds the 5 styles as library rows with fixed ids and `look` set, plus `LOOK_STYLE_SPECS`. They are not adopted by the demo brand, which keeps the demo brand's production unchanged until the lead wires `tokensForStyle` into production. The dashboard's Styles screen lists every style, so the five show there with their previews.
- **`styles.test.ts`:**
  - each look has a preview and a seeded style;
  - the brand's name and handle carry through;
  - every pair of looks differs in ground, display face, palette and caption treatment;
  - previews stay within the spec's components and end on the end card;
  - cover text stays inside the crop-safe box.
- **`styles.render.ts`:** renders every scene of each look's Hindi 9:16 preview, plus both covers, and checks the size and that nothing is blank.
- **`pnpm test:render`** now also runs the layout, styles and components tests.
