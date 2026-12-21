# Motion engine: documentary craft for any topic

Status: design, 2026-12-22. Briefs `docs/briefs/lf1-*.md` to `lf12-*.md` build it.

## Goal

The operator showed a prompt (`docs/research/documentary-prompt-example.md`) that asks for a 15-minute documentary drawn entirely in code. It has a hook of flash cuts and a reveal, and nine chapters with title cards and a timeline ruler. Each era has its own look. Every narration line is animated literally, people appear as name cards and never as faces, and subtitles are burned in. The voice is open-source TTS with timings, the score is generated per era, every on-screen action has a sound effect, and still frames are checked before rendering. They want every Studio video, for any topic, short or long, for many users, to have that craft, "a full system which won't be breaking".

The prompt describes one film made by hand by one agent. Studio has to make the same thing repeatable. So the craft moves out of prose and into data, code and checks:

- A typed **film plan** says what is on screen, when, in which look, and which sounds it makes.
- A **library of motion parts** draws it. Code draws every part, and agents only pick parts and fill their props.
- **Look packs** hold the era and mood as data.
- **Checks** at every stage fail a scene with a reason, before anything expensive runs.

Most of this already exists in Studio for short videos. This design widens it; it does not build a second system.

## What Studio has today, and what it lacks

| Need from the example | Studio today | Gap |
| --- | --- | --- |
| Script with sources | `Script` (`core/src/script.ts`): lines with beats and claims, each claim with a source URL | No chapters. No quote type. No source passage, so a quote or date cannot be checked against the words of the source |
| Scenes that follow the voice | `ScenePlan` (`core/src/scene.ts`): one of 19 components per run of whole lines, props checked by schema | A scene cannot act on a word inside a line (the Turing machine steps when the voice says "reads") |
| Motion graphics | 19 Remotion components, a motion language (`render/src/remotion/motion.ts`), text measured with bundled fonts, safe areas | No parts that simulate (tape machine, perceptron, board, arcs). No name card, title card with ruler, typewriter page, flash montage, credits |
| A look per era | `DesignTokens.look` (ground, grain, card, emphasis), 5 style looks, 2 reel looks | One look per video. No textures (paper, photo print, CRT), no dust or scratches |
| Voice with timings | `VoiceProvider` returns a WAV and word times per line; `fake`, `say`, ElevenLabs; pronunciation dictionary; lines cached by hash | No open-source neural voice |
| Score | `SynthMusic` (`media/src/music`): one pulsing triad from `aevalsrc`, the same for every video | Does not follow mood, era or structure |
| Sound effects | 30-odd synthesised sounds and a measured mix for reels (`media/src/sfx/`), cue names per picture event | Generated videos get no effects. No typewriter, relay, gears, projector, Go stone, static, heartbeat |
| Render that survives | Per-scene render with a 180 s limit, finished scenes cached by input hash (`render/src/driver/checkpoint.ts`), preflight, a patched renderer that survives two renders at once | Scenes render one at a time. A long film is one input with one look |
| Checks | Plan validation, craft rules (`core/src/craft/`), render QA (`media/src/reel-qa/`), a frame check that reads text metrics and one still per scene | The frame check runs after the full render. A failure sends the whole plan back to the planner |
| Facts | Every claim cites a URL in the script's sources; on-screen figures must come from claim figures; the reviewer cross-checks source pages | Fine for 60 seconds. At 15 minutes the writer cannot hold it in one call, and nothing checks a quote word for word |

## Research findings

Each line has its source. "Unconfirmed" means the source could not be read; "inferred" is our reading.

### Renderer

1. Remotion's `renderMedia` takes `frameRange` as one range or several ordered ranges, `concurrency` defaults to half the CPU threads capped at 8, and `separateAudioTo` and `enforceAudioTrack` exist for renders that will be joined. https://www.remotion.dev/docs/renderer/render-media
2. `combineChunks()` joins chunk files, which must share fps, codec and audio settings; it is the advanced API Lambda uses. https://www.remotion.dev/docs/renderer/combine-chunks
3. `renderStill` renders one frame; `renderFrames` takes a list of frames. https://www.remotion.dev/docs/renderer/render-still
4. Determinism: drive everything from `useCurrentFrame()`, use Remotion's `random()` not `Math.random`, wait for fonts with `delayRender`, avoid CSS animations, because frames render out of order. https://www.remotion.dev/docs/flickering
5. Headless rendering has no GPU; `filter: blur()`, shadows and gradients are slow on GPU-less machines. https://www.remotion.dev/docs/gpu , https://www.remotion.dev/docs/performance
6. Remotion publishes no speed figures and tells you to run `npx remotion benchmark`. https://www.remotion.dev/docs/performance
7. Licence: free for individuals and companies of up to 3 people; above that a Company License. "Automators" costs $0.01 per render with a $100 monthly minimum and is "for batch rendering and automated video products". https://github.com/remotion-dev/remotion/blob/main/LICENSE.md , https://www.remotion.dev/docs/license/pricing
8. Letting users render personalised videos from your template is allowed; letting users upload their own Remotion code is not. A desktop app is allowed with "an abstraction layer between the end-user and the Remotion Software", and the licence must stay active for a year after the last release. https://www.remotion.dev/docs/license/faq , https://www.remotion.dev/docs/terms
9. Whether each desktop user's local render counts as an Automators render is unconfirmed; the pricing page does not define "render".
10. `@napi-rs/canvas` is a Skia binding for Node with no system dependencies, MIT. https://github.com/Brooooooklyn/canvas , https://raw.githubusercontent.com/Brooooooklyn/canvas/main/LICENSE

### Open-source voice

11. Kokoro-82M: code and weights Apache-2.0, 54 voices in 9 languages. https://huggingface.co/hexgrad/Kokoro-82M , https://github.com/hexgrad/kokoro
12. Kokoro has 4 Hindi voices (`hf_alpha`, `hf_beta`, `hm_omega`, `hm_psi`), each graded C by its author. https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md
13. Kokoro's Python pipeline puts `start_ts` and `end_ts` on tokens for English only; other languages get `pred_dur` (frame durations, 40 per second) but no token times. https://raw.githubusercontent.com/hexgrad/kokoro/main/kokoro/pipeline.py
14. Pronunciation override is inline markup, `[Kokoro](/kˈOkəɹO/)`. https://github.com/hexgrad/kokoro
15. kokoro-js runs Kokoro in Node on CPU through Transformers.js (fp32 to q4), Apache-2.0, and documents no timings. https://github.com/hexgrad/kokoro/blob/main/kokoro.js/README.md
16. kokoro-js depends on `phonemizer` 1.2.x, labelled Apache-2.0, which describes itself as "text to phones converter using eSpeak NG". https://registry.npmjs.org/phonemizer/latest . eSpeak NG is GPL-3.0-or-later. https://github.com/espeak-ng/espeak-ng . Inferred: the npm label does not settle what bundling it in a distributed desktop app means; that needs a licence read.
17. Piper's active repository is GPL-3.0 and embeds eSpeak NG. https://github.com/OHF-Voice/piper1-gpl
18. F5-TTS weights are CC-BY-NC-4.0, not for commercial use. https://huggingface.co/SWivid/F5-TTS . IndicF5 is tagged MIT but built on F5-TTS with no base-weight licence stated. https://huggingface.co/ai4bharat/IndicF5
19. Indic Parler-TTS: Apache-2.0, 0.9B parameters, gated download, official Hindi voices. https://huggingface.co/ai4bharat/indic-parler-tts
20. Chatterbox is MIT, has a Hindi fine-tune, watermarks all output, and its README calls it retired and unmaintained. https://github.com/resemble-ai/chatterbox
21. The default aligner model of ctc-forced-aligner is CC-BY-NC-4.0. https://github.com/MahmoudAshraf97/ctc-forced-aligner . Studio already ships whisper.cpp for footage, which gives word times (`media/src/transcribe/`).
22. Not checked: speed on a laptop CPU and on Apple silicon for any model, and TTS Arena ranks (the page showed no leaderboard). Measure Kokoro on this machine in unit lf2.

### Score and mix

23. Karplus-Strong (a noise burst through a delay line with a lowpass loss filter) models a plucked string. https://ccrma.stanford.edu/~jos/pasp/Karplus_Strong_Algorithm.html
24. Tone.js is MIT and renders offline, but in Node it needs a Web Audio polyfill. https://github.com/Tonejs/Tone.js , https://tonejs.github.io/docs/14.5.3/fn/Offline
25. MusicGen weights are CC-BY-NC-4.0. https://huggingface.co/facebook/musicgen-small . Stable Audio Open uses its own community licence, at most 47 s of output, and a GPU. https://huggingface.co/stabilityai/stable-audio-open-1.0
26. MuseScore General and FluidR3Mono soundfonts are MIT. https://musescore.org/en/handbook/3/soundfonts-and-sfz-files
27. EBU R128: −23 LUFS, true peak at most −1 dBTP, measured per ITU-R BS.1770. https://en.wikipedia.org/wiki/EBU_R_128 (the EBU PDF could not be read).
28. YouTube's −14 LUFS playback normalisation is widely reported but not on an official page we could read. Studio already masters to −14 LUFS (`TARGET_LUFS`), with −1.5 dBTP (`mixLimits`).
29. FFmpeg `afir` convolves with an impulse response given as a second input. https://ffmpeg.org/ffmpeg-filters.html#afir
30. What makes synthesis sound like music and not tones: voiced chords with smooth voice leading, envelopes, detuned unison, filter movement, humanised timing and velocity, arrangement in sections with layers entering and leaving. Inferred from https://ccrma.stanford.edu/~jos/ and the Sound On Sound "Synth Secrets" series (https://www.soundonsound.com/series/synth-secrets), not read page by page.

### Motion parts, checks, facts, tokens

31. TheoremExplainAgent (planner plus Manim-coding agent) reaches 10-minute videos; its common failures are invented Manim functions and layout problems. https://arxiv.org/abs/2502.19400
32. Code2Video uses planner, coder and a vision-language critic that fixes layout. https://arxiv.org/abs/2510.01174 . Inferred from both papers: an agent that writes animation code fails on invented APIs and layout, so an agent should pick a part and fill its props, and our code should draw it. Studio's scene planner already works that way.
33. Vega-Lite is a JSON grammar of graphics (marks, encodings, transforms), the precedent for describing a picture as data. https://vega.github.io/vega-lite/docs/ . Manim separates drawable objects, animations and the scene script. https://docs.manim.community/en/stable/guides/deep_dive.html
34. WCAG 2.2 contrast ratio is (L1 + 0.05) / (L2 + 0.05); 4.5:1 for text, 3:1 for large text. https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio , https://www.w3.org/WAI/GL/wiki/Relative_luminance
35. FActScore splits text into atomic facts and scores the share a knowledge source supports. https://arxiv.org/abs/2305.14251 . SAFE checks each fact with searches and agreed with human raters on about 72% of facts. https://arxiv.org/abs/2403.18802 . VeriScore extracts only verifiable claims. https://arxiv.org/abs/2406.19276
36. Anthropic prompt caching: reads cost 0.1× input (0.05× on Opus 5.5 and Sonnet 5.5), 5-minute writes 1.25×, minimum 512 tokens on current models, up to 4 breakpoints. https://platform.claude.com/docs/en/build-with-claude/prompt-caching
37. OpenAI caches an exact prefix of 1,024 tokens or more automatically. https://developers.openai.com/api/docs/guides/prompt-caching
38. Changing a structured-output schema invalidates the prompt cache. https://platform.claude.com/docs/en/build-with-claude/structured-outputs

## Decisions

### 1. Remotion stays the one renderer

Everything in the example can be drawn in Remotion. The canvas-and-FFmpeg pipeline in the example is one agent's convenience, not a capability Remotion lacks (findings 1 to 6). What changes is how heavy effects are made:

- **Textures are images, not filters.** Grain, dust, scratches, paper fibre, photo-print halftone and CRT scanlines are precomputed tiles, made once per look pack by a script that uses FFmpeg (already a dependency) and committed with their recipe. A scene draws a tile with `<Img>` and moves it by a seeded offset each frame. No `filter: blur()` or `feTurbulence` per frame (finding 5).
- **Simulations are pure functions of the frame.** A tape machine, a perceptron or an A* search is computed from `(props, seed, frame)` in plain TypeScript and drawn as SVG. The perceptron really learns: its weights at frame f come from replaying the update rule up to the step that frame shows.
- **A canvas is allowed inside a part** for dense drawing (thousands of points, a Go board's stones and glow) driven by `useCurrentFrame`. It runs on the CPU like everything else in headless Chrome.
- **The live waveform** is computed from the voice WAV by `media` (one amplitude value per frame) and passed in as props. Nothing analyses audio inside the browser.
- **A film renders by chapter.** Each chapter is its own `RenderInput` with its own look, rendered scene by scene through the existing checkpoint, and chapters run in parallel up to a limit. Clips are joined with the existing `concatVideos`; audio is mixed separately and muxed once (finding 1).
- `@napi-rs/canvas` is not added to the renderer. It is MIT and fine to use (finding 10) if the texture script ever needs it.

**For the operator:** the hosted app and the desktop app both need a Remotion Company License once the company has four people, and the Automators plan is priced per render (findings 7 to 9). Ask Remotion in writing whether a render on a user's own machine counts.

### 2. One plan, widened into a film

The scene plan stays the single source of what is drawn. It gains structure, not a sibling.

```
Script
  chapters: Chapter[]            new, optional (absent = one implicit chapter)
  lines: ScriptLine[]            + chapterId
  sources: ScriptSource[]
  quotes: Quote[]                new: exact words, who, the source passage they come from
ScenePlan
  scenes: Scene[]                + anchors, + seed (look comes from the chapter)
FilmPlan (derived in code, never written by an agent)
  chapters: { chapter, look: LookPack, scenes: TimedScene[], cues: Cue[] }[]
  score: ScorePlan
```

A **chapter** is the unit of structure, look, rendering and repair:

```ts
// core/src/film.ts (lf1)
export const ChapterKind = z.enum(["hook", "cold_open", "chapter", "epilogue", "credits"]);
export const Chapter = z.strictObject({
  id: z.string().regex(/^C\d+$/),
  kind: ChapterKind,
  number: z.int().positive().optional(),   // shown on the title card; only for kind "chapter"
  title: text(48),
  years: z.strictObject({ from: z.int(), to: z.int() }).optional(),  // drives the timeline ruler
  look: LookPackId,                         // which look pack draws it
  mood: Mood,                               // tense | wonder | sombre | hopeful | neutral | triumphant
});
```

Rules, checked by `validateFilm` in code:

- A long film is `hook?`, then `cold_open?`, then one or more `chapter`, then `epilogue?`, then `credits`. A short video is one chapter with no title card.
- Each line belongs to exactly one chapter, and chapters appear in line order.
- Every chapter of kind `chapter` opens with a `chapter_title` scene, generated in code from the chapter's fields, not chosen by the planner.
- Years on a title card must lie within the film's ruler and must each be backed by a claim (decision 10).
- `credits` is generated in code from `Script.sources`; no agent writes it.

**Anchors** let a scene act on a word inside a line:

```ts
// core/src/scene.ts (lf1)
export const Anchor = z.strictObject({
  lineId: z.string(),
  word: text(32),               // copied exactly from the line, checked in code
  occurrence: z.int().min(1).default(1),
  action: z.string().max(24),   // one of the part's declared actions, e.g. "step", "reveal", "stamp"
});
// Scene gains: anchors: Anchor[] (max 8), seed: z.int().nonnegative() (filled by code if absent)
```

`timeScenes` already turns lines into milliseconds. It now also resolves each anchor to the start time of that word from the voice's word timings, so a part receives `actions: { action, atMs }[]` and needs no knowledge of the script.

### 3. Motion parts: the components, with a manifest

The 19 components are kept and keep their ids, schemas and implementations. "Part" is the design's word for a component plus a manifest. The manifest is pure data in `core` and is what makes the library usable by agents and checks:

```ts
// core/src/parts.ts (lf1)
export interface PartManifest<K extends ComponentId> {
  id: K;
  kind: PartKind;          // people | time | text | document | data | system | game | network | language | code | place | structure
  note: string;            // the one line the planner sees (today's COMPONENT_NOTES)
  actions: readonly string[];       // anchor actions it understands; [] if none
  cues: (props, actions) => CueAt[];// the sound cues it makes, in scene time; pure
  busiestAt: (props, durationMs, actions) => number; // ms of the frame with the most on screen, for still checks
  minMs: number; maxMs?: number;    // how long it needs to read
  looks?: readonly LookPackId[];    // looks it is drawn for; absent = all
}
export const PARTS: { [K in ComponentId]: PartManifest<K> };
```

Each part's props schema and manifest move into one file per part, `core/src/parts/<id>.ts`, and `COMPONENT_PROPS`, `COMPONENT_NOTES` and `PARTS` are assembled from those files in `core/src/parts/index.ts`. Today all 19 schemas sit in `scene.ts`, so two builders adding parts at once would edit the same file; one file per part removes the sharing instead of queueing it. The renderer's registry (`render/src/remotion/components/index.ts`) keeps its shape. Adding a part is then two new files (`core/src/parts/<id>.ts`, `render/src/remotion/components/<id>.tsx`) and one added line in each of three lists (`COMPONENT_IDS`, `core/src/parts/index.ts`, the renderer registry). A registry test fails naming whichever piece is missing.

New parts, by kind (lf1 builds the first three, lf5 to lf7 the rest):

| Kind | Parts |
| --- | --- |
| structure | `chapter_title` (number, title, years, timeline ruler with a marker sliding to "now"), `flash_montage` (frozen frames of other scenes with their year, cut faster over a heartbeat), `credits_roll` |
| people | `name_card` (initials medallion, name, dates, role; never a face), `portrait_initials` (two to four name cards side by side) |
| text | `typewriter_page` (typed on paper with a carriage), `script_scroll` (the film's own script scrolling) |
| document | `document_highlight` (exists), `press_clipping` (a headline drawn as a period newspaper; our words, labelled "illustration") |
| time | `timeline` (exists), `year_rewind` (a counter spinning from one year to another), `odometer` (rolling result wheels) |
| system | `tape_machine` (a Turing machine running a given rule table), `state_machine`, `gear_train`, `relay_bank` |
| network | `neuron` (McCulloch-Pitts unit with inputs and threshold), `perceptron` (learns a given point set on screen; XOR fails), `layered_net` (glowing layers, forward pass), `graph_search` (A* on a grid with open and closed sets) |
| game | `board` (chess, checkers or Go, a move list played in order, one move marked) |
| data | `bar_chart`, `line_chart`, `stat_callout` (exist), `bar_race` |
| language | `attention_arcs` (arcs between words with weights), `token_stream` (next-word prediction with candidate probabilities), `chat_window` |
| code | `code_block` (exists), `code_scroll` (real source text scrolling, supplied by code) |
| place | `map_callout` (exists) |
| media | `waveform_reveal` (the voice's own waveform, glitching into a word) |

Three rules keep parts from looking templated, since this is the thing the operator will notice first:

- **Seeded variation inside each part.** Every part takes `seed` and varies within a declared range: entrance order, camera drift, density, which corner a label sits in, ruler tick spacing. Same seed, same frames.
- **The look pack restyles every part.** Palette, type, card treatment, texture and transitions change per chapter, so the same `name_card` reads as an engraving in 1840 and a glowing card in 2017.
- **Composition rules in code.** `MAX_SAME_COMPONENT_RUN` (2) stays. New film rules: no part more than N times per chapter (N from the manifest), at least three kinds per chapter of more than six scenes, and a picture change at least every 6 seconds (the craft rule `picture_change_interval`, applied to generated videos).

Props that carry facts (years, numbers, names, quotes) are checked against the script in code (decision 10). Props that carry simulation inputs (a rule table, a move list, a point set) are checked by the part's own schema, such as "the tape machine halts within the scene" or "every Go move is on an empty point".

### 4. Look packs: an era or mood as data

```ts
// core/src/look-pack.ts (lf1)
export const LookPack = z.strictObject({
  id: LookPackId,                         // "engraving", "photo_print", "crt_green", "winter", "amber_crt", "neural_navy", ...
  label: text(40),
  tokens: DesignTokensPatch,              // colours, fonts, radius, motion, look grammar: a partial DesignTokens
  texture: z.strictObject({
    ground: z.enum(["paper", "photo", "crt", "glass", "flat", "glow"]),
    grain: z.number().min(0).max(0.3),
    dust: z.number().min(0).max(1),
    scratches: z.number().min(0).max(1),
    vignette: z.number().min(0).max(1),
    scanlines: z.number().min(0).max(1),
    tint: hexColor.optional(),            // sepia, icy blue, amber
    drift: z.enum(["none", "ken_burns", "float"]),  // slow zoom and pan on "photo prints"
  }),
  illustrationLabel: z.boolean(),         // print "illustration" on drawn period images
  transitions: z.array(SceneTransition).min(1),
  score: ScoreStyleId,                    // decision 7; the ids are listed there and defined here
});
```

A brand's own tokens still apply where a pack leaves a field unset, so a brand keeps its handle and caption treatment. Today's five style looks become look packs with the same values, so nothing a short video draws changes. The reel looks (`minimal`, `editorial`) stay in the reel kit: they draw over filmed footage, which is a different job.

First packs, from the example: `engraving` (sepia paper, grain, dust, scratches; 1600s to 1940s), `photo_print` (black-and-white print with Ken Burns drift; 1950s to 60s), `crt_green` (terminal), `winter` (icy blue for the AI winters), `amber_crt` (80s screens), `neural_navy` (dark navy, cyan and gold glow). Two general packs for topics with no era: `studio_clean` and `newsroom`. The writer's outline picks a pack per chapter from the list by id; it never invents one.

### 5. Long-form structure

The structure is code with agent-written content:

| Segment | Who decides what | Parts |
| --- | --- | --- |
| Hook (≤ 25 s) | Code picks the 8 to 12 scenes with the strongest anchors and years from the finished plan; the planner writes nothing for it | `flash_montage`, then the reveal scenes (`code_scroll` of the real part sources, `script_scroll` of the real script, `waveform_reveal`), `year_rewind` |
| Cold open | Writer | Any part; usually `typewriter_page` |
| Chapters | Writer writes lines per chapter; planner plans scenes per chapter | `chapter_title` first (code), then any parts |
| Epilogue | Writer | Usually `portrait_initials`, `typewriter_page` |
| Credits | Code, from `Script.sources` | `credits_roll` |

The hook is planned last, because it quotes the film. Its frames are other scenes' frames, drawn by the same `SceneView` at a frozen frame (the way `StillComposition` already draws one), so the hook needs no assets of its own.

Short videos keep today's beats (`StyleSpec.beats`) as one implicit chapter. The same parts, look packs, cues and score apply to them.

### 6. Voice and timing

The `VoiceProvider` interface stays: `synthesize(text, voiceId, language) → { audio, words }`. Synthesis is already per line, cached by hash in object storage, and validated so every word has an increasing time. Changes:

- **`KokoroVoice`**, first open-source provider, through kokoro-js in Node so no Python ships (findings 11, 15). One line per call, which pins sentence boundaries exactly.
- **Word times**, in order of preference: durations from the model if kokoro-js exposes them (unconfirmed, finding 15; the Python pipeline has them for English, finding 13); otherwise align the line's known text against whisper.cpp word times from the synthesised audio, which Studio already runs for footage (finding 21); otherwise spread the line's measured length over its words by syllable count. Whichever path ran is recorded on the track so the craft check can tell estimated times from measured ones.
- **Pronunciation**: the brand dictionary already respells words. It gains phoneme entries, written `/ipa/`, which a provider that understands them (Kokoro's `[word](/ipa/)` markup, finding 14) receives as phonemes and others receive as the respelling. A film's names (Leibniz, Lovelace, Shakey) become per-video dictionary entries the writer proposes and code checks.
- **Hindi**: Kokoro's Hindi voices first (finding 12, graded C), checked by ear. Indic Parler-TTS (finding 19) is the upgrade path, as an optional download that runs out of process.
- **Not used**: Piper (GPL, finding 17), F5-TTS and IndicF5 (non-commercial or unclear, finding 18), Chatterbox (retired, watermarked, finding 20).

Captions are already regenerated from display text and word times (`timeCaptions`) and burned in by the caption layer. Long-form uses `phrase_block` captions at 16:9, timed per sentence as the example asks.

### 7. Score

`SynthMusic` is replaced by a score engine in plain TypeScript writing `Float32Array`, with no Web Audio polyfill and no samples (findings 23 to 26):

- **ScorePlan, derived in code** from the film: one segment per chapter with its look pack's `score` style and the chapter's `mood`, section boundaries at scene changes, swells into title cards, a stop before the hook's boom, and hits at chosen cues (decision 8).
- **Score styles are data**: mode, progression pool, tempo range, instruments, density, filter, reverb. First styles: `baroque_pluck` (Karplus-Strong harpsichord, counterpoint, dry), `tape_fifties` (sine organ, tape wobble, tremolo), `terminal_pulse`, `winter_drone`, `fm_eighties` (detuned saws, FM e-piano), `neural_ambient` (pads, slow filter, long reverb), plus `neutral_bed` for short videos.
- **Music, not tones**: voiced chords with common tones held, ADSR on every note, detuned unison, filter motion, humanised timing (about ±15 ms) and velocity, layers entering and leaving by section. Seeded, so the same plan gives the same audio, and tested by hash.
- **Mix**: ducking is gain automation computed from the voice's word times (about −12 dB under speech, 80 ms attack, 400 ms release), not a sidechain compressor. Light reverb on the music bus through `afir` with a generated impulse (finding 29). Master in two passes with `loudnorm`, then measure again and assert −14 LUFS ±1 and true peak ≤ −1.5 dBTP, the limits Studio already enforces (`mixLimits`).

### 8. Sound effects for every action

Parts declare cues; look packs choose sounds; the mixer places them:

- **Cue names are a fixed vocabulary in `core`** (`core/src/cues.ts`): `type_key`, `carriage_return`, `stamp`, `page_turn`, `projector_start`, `projector_loop`, `relay_click`, `gear_turn`, `tape_step`, `stone_place`, `chess_move`, `checker_move`, `static_burst`, `heartbeat`, `boom`, `riser`, `whoosh`, `glitch`, `tick`, `ping`, `counter_roll`, `ruler_slide`, `card_in`, `card_out`, `impact`, `bell`, `rewind`. Today's `pictureSounds` keys map onto them.
- A part's manifest returns its cues in scene time from its props and anchor actions: a `typewriter_page` emits one `type_key` per character at the typing rate; a `board` emits `stone_place` at each move.
- Each look pack has an **sfx kit**, keyed by the pack's id, that maps each cue to a synthesised sound and gain, so `type_key` is a heavy manual typewriter in `engraving` and a soft terminal click in `crt_green`.
- The existing mixer (`media/src/sfx/index.ts`) places them, keeps them under the voice by its measured limits, and the existing craft rules (`sound_loud_spacing`, `sound_no_triple_repeat`) thin them. A sound that would land on a stressed word of narration is moved to the nearest gap or dropped, by rule.

### 9. Checks at each stage, and how a film survives a failure

| Stage | Check | Runs as | On failure |
| --- | --- | --- | --- |
| Outline | `validateFilm`: structure, chapter order, known look packs, years in range | Code | Outline agent retried with the problems (existing runner, 3 attempts) |
| Script, per chapter | Claim ledger, quotes, numbers and years (decision 10) | Code, then one small model call per chapter for claim support | That chapter's writer retried; then the video is held with the chapter named |
| Plan, per chapter | `validateScenePlan` plus anchors resolve, part rules, composition rules | Code | That chapter's planner retried with the problems |
| Stills, per scene | Render the busiest frame and the last frame of every scene (`renderFrames`) and check measured text boxes: overflow, overlap, outside the safe area, size below the floor, WCAG contrast against the sampled ground (finding 34) | Code | That scene is re-planned alone |
| Look, sampled | The vision check reads only stills code could not judge (a part with no measured boxes) and one per chapter | Small vision model | That scene is re-planned alone |
| Render, per chapter | Each scene renders with the existing checkpoint and timeout; chapters in parallel | Code | A scene that fails twice is replaced by a `kinetic_captions` scene over the same lines and marked `fallback`; the chapter still renders |
| Film | Existing render checks (format, constant fps, A/V sync, black and frozen stretches, voice sync), loudness, peaks, share of fallback scenes | Code | More than 10% fallback, or any check failing, holds the video with the scenes named |

What changes from today: the frame check moves before the full render and runs on stills; a failure repairs one scene, not the whole plan; finished scenes stay cached across repairs because the cache key is the scene's own input. The film is never re-rendered for one bad scene.

Every stage writes its artifact per chapter, so a crash resumes at the first chapter without one, and a rerun with the same input writes nothing new (the rule the footage stages already follow).

### 10. Facts at fifteen minutes

- **Research first, writing second.** The writer's research step saves a `research_notes` artifact: each source with URL, title, publisher and the exact passages used, each passage with an id. The writer then cites passage ids, not just URLs.
- **Quotes are code-checked.** A `Quote` holds the exact words, who said them, and a passage id. `validateScript` fails any quote whose words are not a substring of that passage after whitespace and quote-mark normalisation. Text in quotation marks in a line or a prop must be one of the script's quotes. Anything else must be a paraphrase without quotation marks. This is the example's rule ("no invented quotes"), made mechanical.
- **Numbers and years on screen come from claims.** The planner's existing check (`checkPlan` in `plan-scenes.ts`: chart values must be claim figures) widens to every part: years on title cards and timelines, dates on name cards, values on odometers and boards.
- **Claim support is checked per chapter by a small model**, VeriScore style (finding 35): for each claim, does its cited passage support it, yes or no with the words that do. Unsupported claims go back to that chapter's writer once.
- **The reviewer** keeps its six checks and sees, per chapter, one still per scene and the claims with their passages, instead of whole pages.

The example's own ledger shows the gap this closes: as written so far it cites "Britannica / Wikipedia" with no URL or passage, so nothing can check it.

### 11. Fewest tokens

Code does everything that is not judgment: structure, timing, anchors to milliseconds, cues, score, look styling, hook selection, credits, layout and contrast checks, number and quote checks, caching, joins. Agents do five things, each called with only what it needs:

| Call | Count for a 15-minute film | Sends | Returns |
| --- | --- | --- | --- |
| Outline | 1 | Topic, angle, brief, list of look-pack ids with one line each, chapter count | Chapters with titles, years, look, mood, and the facts each must cover |
| Research and write, per chapter | 9 to 11 | The outline, this chapter's entry, the previous chapter's last two lines, the brand voice | Lines, claims, quotes, passages |
| Claim support, per chapter | 9 to 11 | Claims with their passages only | Yes or no per claim with evidence words |
| Plan, per chapter | 9 to 11 | Part catalog (cached prefix), this chapter's lines with claims, its look | Scenes with parts, props and anchors |
| Vision, sampled | about 15 stills | One still and the part's note | Problems or none |

- The part catalog and its schemas are the first block of the planner's prompt and never change within a run, so chapters 2 onward read it from the cache (finding 36: 0.05× to 0.1× of input price). One schema per role, never edited mid-run (finding 38).
- The planner sees only parts allowed in the chapter's look, grouped by kind, with the compact schema.
- Claim support and sampled vision run on the cheapest model that passes the role's eval (unit `te1-token-efficiency`).
- A rerun of any stage with the same input makes no call: artifacts are per chapter and keyed by their input.
- Measuring: `te1-token-efficiency` is briefed to record tokens per role per video. Unit lf12 reports tokens and cost for the remake. Guess, to be replaced by that measurement: about 400k input tokens, much of it cached, and 60k output tokens for 15 minutes.

### 12. Many users

Nothing here is per-operator. Look packs, parts, score styles and sfx kits are code in the repository, the same for every workspace. A brand may set a default look pack and voice. Rendering runs where the multi-user design puts it (`docs/briefs/m0-multi-user-architecture.md`): on the user's machine in the desktop app, on our workers in the hosted app. Chapter-parallel rendering is what makes a 15-minute film finish in reasonable time on a hosted worker pool. Kokoro runs on CPU in both. A user never supplies Remotion code or a part; they supply a topic and script, which is what the Remotion licence allows (finding 8).

## What changes in existing contracts

| Contract | Change | Back-compatible |
| --- | --- | --- |
| `Script` (`core/src/script.ts`) | Adds optional `chapters`, `ScriptLine.chapterId`, `quotes`, `ScriptSource.passages` | Yes: absent fields mean one chapter, no quotes. Existing scripts parse |
| `Scene` (`core/src/scene.ts`) | Adds `anchors` (default `[]`) and `seed` (filled by code) | Yes |
| `COMPONENT_IDS`, `COMPONENT_PROPS` | Gain new ids; each schema moves from `scene.ts` to `core/src/parts/<id>.ts`; `COMPONENT_NOTES` becomes `PARTS[id].note` | Yes for plans and imports: `COMPONENT_PROPS` is still exported from `@studio/core`. `COMPONENT_NOTES` callers migrate in lf1 and the name is deleted |
| `validateScenePlan` | Adds anchor, part and per-chapter composition rules; checks the plan per chapter when the script has chapters | Yes |
| `TimedScene`, `RenderInput` (`core/src/media.ts`) | `TimedScene` gains `actions: {action, atMs}[]` and `seed`; `RenderInput` gains `chapterId` and `texture` | Yes, defaults |
| `DesignTokens.look` | Unchanged. Look packs produce a full `DesignTokens` plus a texture; style looks become packs with the same values | Yes |
| `StyleSpec` (`core/src/brand.ts`) | Adds optional `lookPacks` (allowed packs) and `format: "film"` beside `short` and `long` | Yes |
| `MusicProvider` (`media/src/music`) | `generate(durationMs, output)` becomes `generate(plan: ScorePlan, output)`; `SynthMusic` is deleted once the driver calls the new engine | No: one caller, `renderProduction`, migrated in the same unit |
| `VoiceTrack` | Adds `timing: "model" \| "aligned" \| "estimated"` | Yes, default `"model"` for existing providers |
| `renderProduction` (`render/src/driver/index.ts`) | Takes chapters: renders each chapter's input, in parallel up to a limit, joins, mixes voice, score and cues once | One caller, migrated in lf11 |
| Frame check | Moves before the full render and runs on stills per scene; failure re-plans that scene | The `frame_check` artifact keeps its shape, gains `stage: "stills"` |
| 12 states | Unchanged. A long film moves through the same states; per-chapter artifacts live inside `scripted`, `planned` and `rendered` | Yes |

## Units

Each brief lists the files it owns; no two own the same file.

| Unit | Builds | Starts |
| --- | --- | --- |
| lf1 film spine | The contracts above, schemas moved to one file per part, three parts (`chapter_title`, `name_card`, `typewriter_page`), one look pack with textures (`engraving`), cues from parts into the existing effect mixer, one chapter rendered end to end by `pnpm studio film-proof` from a fixture | First |
| lf2 Kokoro voice | `KokoroVoice`, the three word-timing paths, phoneme pronunciation, measured speed | Now, beside lf1 |
| lf3 look packs | The other seven packs, texture tiles with their recipes, per-pack transitions, the five style looks as packs, a contact sheet per pack | After lf1 |
| lf4 score | Score engine, score styles, `ScorePlan` from a film, ducking, reverb, two-pass master | Now, beside lf1 (the film-to-plan function after lf1) |
| lf5 parts: story | People, text, document, time, structure and media parts, including the hook and credits parts | After lf1 |
| lf6 parts: machines and networks | `tape_machine`, `state_machine`, `gear_train`, `relay_bank`, `neuron`, `perceptron`, `layered_net`, `graph_search`, with their simulations | After lf1 |
| lf7 parts: games, language, data | `board`, `attention_arcs`, `token_stream`, `chat_window`, `bar_race`, with their rules | After lf1 |
| lf8 sound kit | The cue vocabulary's sounds, an sfx kit per pack, the rule that moves an effect off a stressed word | Sounds now; kits after lf1 |
| lf9 still checks | Busiest-frame stills, measured box checks, contrast, sampled vision, fallback scenes | After lf1 |
| lf10 facts ledger | Research notes with passages, quote check, numbers and years on screen, claim support per chapter, reviewer per chapter | After lf1 |
| lf11 film pipeline | Outline role, chapter-scoped writer and planner calls, scene-scoped repair, chapter-parallel render with resume, score and effects in the mix, hook assembly, credits, `pnpm studio film` | After lf1, lf9, lf10 |
| lf12 remake proof | The example's cold open and first two chapters remade through Studio, compared still by still, tokens and render time counted | Last |

## Needs the operator

- **Remotion licence.** Company License once Studio has four people, Automators pricing for a product that renders for users. Ask Remotion in writing whether renders on a user's desktop count, and what a "render" is (findings 7 to 9).
- **The eSpeak NG question.** kokoro-js pulls in `phonemizer`, labelled Apache-2.0 but built on eSpeak NG, which is GPL-3.0 (finding 16). Have someone read both before shipping the desktop app. The hosted app does not distribute it, which we infer is lower risk, but have that read too.
- **Voices.** Listen to Kokoro's English voices and its four Hindi voices (graded C by their author) and pick defaults. Decide whether Hindi needs Indic Parler-TTS (gated, 0.9B, Apache-2.0) as an optional download.
- **Cost of hosted rendering.** A 15-minute film is about 27,000 frames at 30 fps. lf1 and lf12 measure seconds per frame on this machine; the hosted price follows from that and needs a decision.
- **What the example is for.** Studio does not copy the example's code. It reproduces the craft through its own parts, and lf12 compares the two side by side.
