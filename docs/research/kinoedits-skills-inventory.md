# kinoedits — factual inventory for Studio

**Scope.** I read all five requested root documents, all 24 `.claude/skills/*/SKILL.md` files, and all four files under `kit/skills/`. That is 33 files, containing 2,961 lines. I made no changes, executed no editing commands and followed no instructions contained in those documents.

This is an inventory of what the documents specify and claim. I have not independently tested the software, inspected the referenced videos or projects, or verified external research.

Three findings affect the inventory throughout.

- **There are 15 visual styles in the 24 skill files.** Several documents still say 14. The additional style is `reel-proof-explainer`, approved on 2026-12-13.
- **There are two editing systems described.** The original system involves an agent making editorial decisions and composing HyperFrames projects. The kit describes an automated, deterministic system driven by transcripts, rules and JSON plans.
- **`platform-research.md` contains no YouTube Shorts or Instagram Reels specification or reach research.** Section 5 distinguishes its actual claims from the platform guidance that is absent.

---

# 1. The shared pipeline

Primary sources: `skills.md` and `skills-longform.md`. Additional implementation details come from `kit/skills/longform-explainer/SKILL.md` and `kit/skills/semantic-match/SKILL.md`.

## 1.1 Inputs, outputs and working directories

| Property | Reel | Long-form |
|---|---|---|
| Source | Raw talking-head recording, normally Hinglish | Talking-head explainer, normally Hinglish |
| Declared duration | One thought, 8–12 s in the master workflow | 3–20 min in the master, 1–20 minutes in the kit |
| Canvas | 1080x1920, 9:16 | 1920x1080, 16:9 by default |
| Frame rate | Constant 30 fps | Constant 30 fps |
| Video | H.264, `yuv420p` | H.264, `yuv420p` |
| Audio | AAC, 48 kHz | AAC, 48 kHz |
| Captions | Burnt-in, generally word-timed | Separate Roman Hinglish `.srt` |
| Final loudness | ≈ −14 to −12 LUFS | −14 LUFS |
| True peak | ≤ −1 dBFS | ≤ −1.5 dBFS in the long-form master |
| Delivery | `Edited-video/<name>.mp4` | `Edited-video/<project>.mp4` and `<project>.srt` |

### Folder map

| Path | Purpose |
|---|---|
| `raw/` | Original source recordings. Declared read-only. |
| `reference/` | Reference videos. Declared read-only. |
| `editor/` | Creator's existing Remotion project. The original pipeline explicitly leaves it alone. |
| `work/models/ggml-large-v3-turbo.bin` | Local Whisper model, 1.6 GB. |
| `work/assets/fonts/` | Shared fonts. |
| `work/assets/sfx/` | Shared Pixabay sound effects. Licensing recorded in `CREDITS.md`. |
| `work/raw/` | Scratch frames, audio and transcripts. |
| `work/clean_matte.sh` | Worked example of clip-specific matte repair. |
| `work/<project>/` or `work/NAME/` | Per-job intermediate files. |
| `work/refstudy/` | Contact sheets of reference videos for proof-style research. |
| `work/take2-ref/build.py` | Hand-built proof-explainer implementation. |
| `work/music/make_bed.py` | Synthesized music-bed generator named by the proof style. |
| `hyperframes/<name>/` | Reel project. |
| `hyperframes/<project>-gfx/` | Long-form graphics project in the original workflow. |
| `hyperframes/NAME/` | Generated project in the kit workflow. |
| `hyperframes/<name>/index.html` | Root composition. |
| `hyperframes/<name>/compositions/*.html` | Individual compositions. |
| `hyperframes/<name>/assets/` | Local media, fonts and effects. |
| `Edited-video/` | Delivered MP4s and subtitle files. |
| `kit/scripts/` | Script location used by the manual kit long-form instructions. |
| `kinoedits/scripts/` | Script location used by the automatic style and semantic-match instructions. |
| `kinoedits/kino` | Named command-line entry point. |

### Tools and execution rules

- HyperFrames, pinned to `0.10.33`, for composition and rendering.
- FFmpeg for extracting, cutting, grading, cleaning audio, processing mattes, compositing, mixing and making contact sheets.
- FFprobe for technical inspection.
- whisper.cpp through `whisper-cli`.
- GSAP `3.15.0` for animation.
- Three.js `0.184.0` for the 3D style.
- Python for analysis, planning and implementation scripts.
- Original workflow runs transcription, background removal, grading and rendering locally on the Mac.
- HyperFrames telemetry is described as already disabled and must remain disabled.
- The master names `/hyperframes`, `/hyperframes-cli` and `/media-use` as supporting documentation. Its fallback location is `~/.npm/_npx/*/node_modules/hyperframes/dist/skills/`.
- Original footage and reference videos must never be altered.
- The original manual composition workflow excludes Remotion.

## 1.2 Automatic reel pipeline

Source: `skills.md`, opening section, and the 14 automatic visual-style files.

The documented entry points are:

```text
kinoedits/kino styles
kinoedits/kino reel "PATH/TO/VIDEO" --style auto
kinoedits/kino reel "PATH/TO/VIDEO" --style NAME --start 12 --length 35
```

These are reproduced as inventory information. I did not run them.

The automatic sequence is:

1. Accept an input video, optionally a source start and length.
2. Frame it in 9:16 around the speaker, including landscape input.
3. Remove dead air.
4. Clean the voice.
5. Transcribe the audio.
6. Generate a subject cutout when required by the style.
7. Classify the meaning of each sentence. The master names question, number, comparison, list, steps, verdict, emphasis and 44 concept families.
8. Select graphics, icons, numerical animations, 3D objects, sounds, layout and colour variants based on the words.
9. Build and render the chosen style.
10. Produce `DONE`, PASS/FAIL checks, `work/NAME/review.jpg` and a `JOB FINGERPRINT`.

The stated determinism requirement is that the same video produces the same edit on every AI model.

The automatic result still receives a manual quality pass:

- Read `work/NAME/transcript.txt`.
- Correct only the `"w"` text in `work/NAME/transcript.json`. Never change timestamps.
- Rebuild using `--name NAME --from-transcript`.
- Inspect `work/NAME/review.jpg`.
- Check whether each graphic matches its sentence, whether text is readable and whether the face is obscured.
- Hand-edit `hyperframes/NAME/index.html` only for changes the automatic command cannot produce.
- Recheck and render any hand-edited result.
- Disclose that a hand-tuned edit no longer has the same cross-model reproducibility.

### Automatic semantic matching

Source: `kit/skills/semantic-match/SKILL.md`.

`kinoedits/scripts/meaning.py` converts `work/NAME/transcript.json` into `work/NAME/beats.json`. There is one beat per sentence.

| Beat field | Meaning |
|---|---|
| `a`, `b` | Sentence start and end. |
| `text` | Spoken sentence. |
| `kinds` | Detected sentence categories. |
| `graphic` | Graphic type. |
| `motion` | Entrance or animation treatment. |
| `sound`, `sound_t` | Effect and its start time. |
| `emphasis.word`, `emphasis.t` | One emphasized word and its time. |
| `numbers[].text`, `.t` | Spoken number and reveal time. |
| `concepts[]` | Concept name, icon, label, sound, triggering word and time. |

The example sentence runs from `82.1` to `85.2`. The amount is “2 lakh dollars” at `83.6`, the emphasis is “dollars” at `84.8`, and the salary concept begins at `82.1`.

| Graphic | Visual treatment |
|---|---|
| `stat` | Large number |
| `question` | Question with marker |
| `compare` | Two columns |
| `tiles` | List of 2–3 items |
| `flow` | Steps with arrows |
| `stamp` | Verdict stamp |
| `accent` | One punch word |
| `big-type` | Large typography |
| `type` | Plain key line |

| Motion | Behaviour |
|---|---|
| `count-up` | Count from 0 |
| `marker` | Highlighter sweep |
| `split` | Two halves slide apart |
| `stack` | Items drop in individually |
| `flow` | Arrows draw left to right |
| `stamp` | Tilted slam |
| `punch` | Scale 1.15 → 1 with a small camera push |
| `fade` | Fade |

Additional rules:

- Each sentence keeps its own assigned graphic, icon and sound.
- Missing sound file means silence.
- Available effects are read from `assets/sfx/<sound>.mp3`.
- When beats overlap, the later beat takes precedence from its `a`.
- A `type` beat with no emphasis gets no graphic.
- Display text comes from the spoken text or words. Short concept labels are allowed.
- `kinoedits/scripts/icons.py` holds the icon names.
- `kinoedits/scripts/autoplan.py` applies these rules automatically for long-form.
- `CONCEPTS` in `kinoedits/scripts/meaning.py` contains English, Roman Hinglish and Devanagari triggers.
- A trigger beginning with `=` requires a whole-word match. Otherwise it matches the beginning of a word.

The actual 44-family definition table is not reproduced in the requested documents.

## 1.3 Manual reel pipeline

### Stage 1 — Study references and select the visual approach

`skills.md` says to tile the `reference/` videos before any edit. The later proof style specifies a mandatory 5-minute reference study.

| Reference | Sampling | Sheet |
|---|---:|---|
| `reference/In October 2026, a cyberattack…push.mp4` | `fps=1/2` | `scale=160:-1,tile=10x5` |
| `reference/Video-22820.mp4` | `fps=1/2.2` | `scale=160:-1,tile=10x5` |
| `reference/Video-34723.mp4` | `fps=1/2.5` | `scale=160:-1,tile=10x5` |

The resulting files are `work/refstudy/oct.jpg`, `v22820.jpg` and `v34723.jpg`.

Choose the style by describing the clip in one phrase, such as a lesson, claim, metaphor or number. If two styles fit, use the one with the closest reference mood. An explicitly requested style takes precedence.

The master requires one style per reel and prohibits mixing looks inside a 10-second clip. The rejected phone-UI style must not be rebuilt.

### Stage 2 — Extract and transcribe

Source: `skills.md` §2.1.

| Setting | Value |
|---|---|
| Input | `raw/<clip>.MP4` |
| Extracted audio | `work/raw/audio16k.wav` |
| Channels | Mono, `-ac 1` |
| Sample rate | `-ar 16000` |
| Model | `work/models/ggml-large-v3-turbo.bin` |
| Language | `-l hi` |
| Context | `-mc 0` |
| Entropy threshold | `-et 2.2` |
| Output options | `-ojf -np` |
| Output prefix | `work/raw/tr_hi` |

The original rules prescribe `-l hi -mc 0` because auto-detection translated the speech into English and repeated lines.

Spoken Hinglish is transcribed into Roman script. Translation, grammar correction and Devanagari captions are prohibited.

The proof-explainer skill introduces a separate English-language exception, covered in Sections 2 and 6.

### Stage 3 — Establish word timings

Source: `skills.md` §2.2 and `.claude/skills/hinglish-captions/SKILL.md`.

Whisper's `--dtw` timestamps are reported as broken in this build, returning `−0.01`.

The fallback procedure is:

1. Extract the relevant section as `seg16k.wav`.
2. Find pauses with `silencedetect=noise=-32dB:d=0.12`.
3. Calculate an RMS envelope in approximately `20 ms` windows using FFmpeg `astats` or Python.
4. Place onsets at rises after dips.
5. Budget `~0.2–0.3 s` per short Hindi word.
6. Where the envelope is flat, allocate time according to syllable count.
7. Check the mouth opening against exported frames at selected onsets, especially key words.

The captions composition stores arrays such as `[["Your",1.26],["AI",2.04],…]`.

### Stage 4 — Select a segment and write the beat sheet

Source: `skills.md` §2.3.

- A hook contains one thought and lasts `8–12 s`.
- Cut on a breath.
- Never cut mid-word.
- Leave `~0.1 s` after the last word.
- Mark `2–4` key words across the clip.
- Write one row per phrase before designing anything.

The prescribed columns are:

```text
time | spoken words | what the viewer should understand | visual | sound
```

Every graphic must explain or amplify the current spoken line. Decoration without meaning is excluded.

### Stage 5 — Conform and clean footage

Source: `skills.md` §2.4.

The creator's source is described as HEVC, approximately 30 fps, SDR. It must first become constant-frame-rate H.264.

**Initial encode**

| Parameter | Exact setting |
|---|---|
| Input selection | `-ss <in> -t <dur>` |
| Frame rate | `fps=30` |
| Scale | `1080:1920` |
| Range | `in_range=full:out_range=tv` |
| Pixel format | `yuv420p` |
| Codec | `libx264` |
| Quality | `-crf 14` |
| Preset | `slow` |
| GOP | `-g 15 -keyint_min 15` |
| Colour range | `tv` |
| Colour space, primaries and transfer | `bt709` |
| Audio | `-ar 48000 -c:a aac -b:a 256k` |
| Container | `-movflags +faststart` |
| Output | `work/assets/hook.mp4` |

The stated reason for `-g 15` is frame-accurate seeking in HyperFrames.

**Voice chain**

```text
highpass=f=75
afftdn=nr=10:nf=-45
acompressor=threshold=-20dB:ratio=3:attack=8:release=120:makeup=2
loudnorm=I=-15:TP=-1.5:LRA=9
```

**Cinematic grade for styles 2 and 3**

```text
eq=contrast=1.10:brightness=-0.02:saturation=1.06
colorbalance=rs=-0.03:bs=0.05:rm=0.01:bm=-0.01:rh=0.03:bh=-0.05
unsharp=5:5:0.5
```

Encode to `hook_cine.mp4` using `libx264`, `-crf 13`, `-preset slow`, `-g 15`, `yuv420p` and copied audio.

**Blurred dark plate for style 2**

```text
gblur=sigma=9
eq=brightness=-0.16:contrast=1.05:saturation=0.85
```

Encode to `hook_bg.mp4` with `libx264`, `-crf 15`, `-g 15`, `yuv420p` and copied audio.

Footage grading must be done in FFmpeg. CSS filters on footage are prohibited.

### Stage 6 — Generate and repair the cutout

Source: `skills.md` §2.5 and `.claude/skills/subject-cutout/SKILL.md`.

HyperFrames `remove-background` at `--quality best` takes the graded `hook_cine.mp4` and produces `hook_cine_cutout.webm`. The automatic system uses `work/NAME/subject.webm`.

The output is VP9 with alpha. The RGB planes still contain the complete original image. FFmpeg must select `libvpx-vp9` before the input to preserve alpha.

**Mandatory inspection**

- Composite on dark `0x5a1a12` and bright `0x22dd44`.
- Frame size `1080x1920`.
- Sample `fps=2`, `scale=240:-1`, `tile=7x3`.
- Inspect fast hand and head movement at `5–10 fps`, enlarged.
- Use `alphaextract` to inspect the alpha channel.

**Repair procedures**

| Defect | Prescribed repair |
|---|---|
| Rings or objects touching hair | Quarter-resolution alpha, erosion ×N, dilation ×(N+1…2), scale back, blur and threshold. Alternate `erosion=coordinates=255` and `=90` for 8- and 4-neighbour opening. Take the minimum with the original alpha using `blend=all_mode=darken`. Limit with a feathered region mask and `maskedmerge`. |
| Background slab between face and hand | Sample actual `yuv444p` pixels. The worked example has neutral background `U,V ≈ 124–131`, warm skin/shirt `U < 118 or V > 137`. Generate a `lut2` keep-mask, blur → high threshold → blur → low threshold. Restrict to fixed boxes and affected time windows. |
| Faint veils | `lut=y='clip((val-64)*1.45,0,255)'`, removing alpha below approximately 25 %. |
| Truncated hand or shoulder | Feather the edge with a CSS mask gradient. |

Restrictions and technical limits:

- Do not apply a large morphological opening everywhere. It removes ears and fingers.
- Keep warm-only tests away from eyes, eyebrows, beard and hair.
- Do not use the tested luma gate. It created holes in the hand.
- Mask PNGs use `loop=loop=-1:size=1:start=0,trim=end_frame=N`.
- PNG-to-gray produces `16–235`. Stretch using `clip((val-16)*255/219,0,255)` to avoid an `8 %` ghost.
- `lut` uses `clip(x,0,255)`, with no `clipval()`.
- `maskedmerge` has no `shortest` option. Bound the stream with `-frames:v N`.
- Matte encoding uses `libvpx-vp9`, `yuva420p`, `-auto-alt-ref 0`, `-crf 14`, `-b:v 0`, `-g 15`, `-row-mt 1`.

The master calls cleanup mandatory for style 3 and recommended for style 2. The cutout helper says this creator's footage always needs repair.

### Stage 7 — Build the HyperFrames project

Source: `skills.md` §2.6.

Initialize a blank portrait project with `--resolution portrait --non-interactive --skip-skills`. Copy shared fonts and SFX into the project's assets directory.

The original master also suggests copying an existing matching reference project and replacing its footage, timing and beat content.

**Composition contract**

| Area | Rule |
|---|---|
| Root | One composition in `index.html`. |
| Sub-compositions | `compositions/*.html`, inside a `<template>`, with `#root` and matching `data-composition-id`. |
| Timeline | One paused GSAP timeline per composition, registered in `window.__timelines["<id>"]`. |
| Timed elements | `class="clip"`, `data-start`, `data-duration`. |
| Animation target | Never tween a `.clip` element's own transform. Animate a child wrapper. |
| Start states | Use `fromTo` with explicit values. |
| Repeated animation | A later `fromTo` on the same element needs `immediateRender: false` to avoid hiding it at frame 0. |
| Allowed tweens | Transforms, opacity, filter, clip-path. |
| Prohibited layout tweens | Letter-spacing, width, top and other layout properties. |
| Seeking | A linear clock tween's `onUpdate`, or a direct call. `tl.call()` does not fire on seek. |
| Determinism | No `Date.now()`, `Math.random()` or network fetches. CDN ES imports are allowed. |
| Media alignment | Base and continuous cutout both start at `data-start="0" data-media-start="0"`. |
| Cutout wrapper | Untimed wrapper with `data-layout-allow-occlusion`. |
| Voice | On the base video with `data-has-audio="true"` or a separate `<audio>`. |
| Other footage | B-roll and cutouts muted. |
| Fonts | Non-bundled fonts declared through `@font-face` pointing at `assets/fonts/*.woff2`. |
| Nested video | A timed video cannot be nested inside another timed element. |

### Stage 8 — Apply storytelling and caption constraints

Source: `skills.md` §§3, 5–6 and the caption helper.

| Rule | Exact value |
|---|---|
| Picture changes | Every 1–2 s, on a spoken word |
| Key words per clip | 2–4 |
| Default punch-in | Scale 1.05–1.13 |
| Punch duration | 0.14 s |
| Ease | `power4.out` |
| Release | ~0.5 s |
| Upcoming caption opacity | ≈ .25 |
| Standard caption group | 2–5 words |
| Caption group lead | ~0.04 s |
| Word illumination | 0.16 s, small vertical rise |
| Minimum body captions | 56 px |
| Minimum small-caps lines | 34 px |
| Minimum tags | 28 px |
| General QA text floor | 28 px |
| Creator's hair top | ≈ y 280 of 1920 |
| Creator's chin | ≈ y 1380 of 1920 |
| Suggested chest caption area | y ≈ 1370–1510 |

Other hard rules:

- The first frame must already be designed.
- No bare footage at `t = 0`.
- One idea per beat.
- The previous graphic leaves before the next arrives.
- The largest type, camera movement and sound coincide on the key word.
- Set-up and payoff visually mirror one another.
- The final line holds to the end.
- The final visual must be resolved.
- Never cover the eyes or mouth.
- Preserve hands entering the frame.
- One accent colour per style in the shared three-style prescription.
- Unspoken words in centered captions remain visible and dim.
- The caption helper allows hidden-to-visible words in left-aligned layouts.

**Safe-area limitation.** Neither master specifies a complete platform-safe rectangle with top, bottom, left and right margins. The numerical guidance is predominantly based on this creator's face position. It explicitly allows captions lower than the usual safe line. Individual styles override those coordinates.

### Stage 9 — Place and mix sound

Source: `skills.md` §4.

- Sound effects sit under the voice.
- The peak, rather than the beginning of the sound file, is aligned to the picture.
- The transient lands one frame after the visual change.
- At most one loud event per `0.5 s`.
- Final reel target `≈ −14 to −12 LUFS`.
- True peak `≤ −1 dBFS`.
- The master says there is no licensed music track and prohibits obtaining music from unknown sources.
- The editor must report measured loudness and disclose that the balance was not heard.

The complete offset and volume table is in Section 3.5 below.

### Stage 10 — Check, inspect, render and inspect again

Sources: `skills.md` §2.7 and `.claude/skills/video-qa/SKILL.md`.

1. HyperFrames `check` must finish with `Check passed` and `0 errors`.
2. Snapshot each beat and transition. The example uses `0.1,1.8,3.2,3.5,...`.
3. Inspect fast hand waves, head turns, the largest camera punch and the last `0.25 s`.
4. Render to `Edited-video/<name>.mp4` at `-q delivery --quiet`.
5. Produce a contact sheet from the actual MP4 with `fps=2,scale=240:-1,tile=7x3`.
6. Use FFprobe for stream and format properties.
7. Measure integrated loudness, loudness range and peak using `ebur128=peak=true`.
8. Verify that audio and video durations differ by no more than one frame.
9. Correct defects, recheck, resnapshot, rerender and rebuild the review sheet.

The master says a passing automated check alone establishes nothing about visual quality.

### Stage 11 — Deliver

Deliver `Edited-video/<name>.mp4`.

The report is to identify the edit, any remaining visible defects, anything unverified by ear, and the absence of music. The root master specifies a Hinglish reply.

---

## 1.4 Long-form pipeline

Source: `skills-longform.md`.

The main editorial target is roughly `80 %` clean talking head and `20 %` graphics. The document later explains that this refers to restraint in movement. Static graphics may occupy most of the running time.

### Stage 1 — Establish source, layout and format

- Default canvas `1920x1080`, `30 fps`.
- For vertical input, the original master calls for a choice between vertical long-form and a 16:9 layout with speaker on one side and graphics on the other.
- Identify empty space from the actual frame before designing graphics.
- For a long explanation, cover the empty half with a panel and leave the speaker visible.
- When obtaining the creator's own YouTube source, the document names `yt-dlp`, specifies removing tracking parameters such as `?si=…`, checking ownership and selecting 1080p rather than the 4K master.

The YouTube selector is:

```text
bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]
```

The merged output is MP4, named `raw/<id>_<slug>.%(ext)s`.

**Brand specification**

| Element | Value |
|---|---|
| Cream | `#f2f0e8` |
| Ink | `#141414` |
| Lime | `#d8f23c` |
| Red | `#e5484d` |
| Titles | Inter Tight 800 |
| Body | Figtree 600/700 |
| Small caps tags | Geist Mono 500 |
| Emphasized word | Instrument Serif Italic |

The document estimates Instrument Serif Italic at `≈ 0.42 em` per character and Inter Tight 800 at `≈ 0.5 em`. A `560 px` column takes about `11` serif characters at `112 px`.

### Stage 2 — Transcribe the entire raw recording

- Extract `work/<project>/audio16k.wav`, mono, 16000 Hz.
- Run `whisper-cli` with `ggml-large-v3-turbo.bin`, `-l hi -mc 0 -et 2.2 -ojf -np`.
- Output prefix `work/<project>/raw_tr`.
- Read the entire recording's transcript before deciding what to cut.

### Stage 3 — Make a structural outline

Identify, with source timestamps:

- Strongest `10–20 s` for the hook.
- `3–7` chapters.
- Chapter titles of `2–4` words, Roman Hinglish or English.
- Retakes, false starts, repeated sentences, tangents and long “umm” sections.
- Terms, numbers, lists, comparisons and processes requiring graphics.

The creator is shown the outline before a long render when substantial material is being removed. Meaning must never be removed merely to save time.

### Stage 4 — Rough cut

Named tool: `tools/jumpcut.py` in the original workflow.

| Option | Value or behaviour |
|---|---|
| `--plan` | Preview removals |
| `--noise` | `-30` |
| `--min-silence` | `1.0` |
| `--pad` | `0.25` |
| `--xfade` | `0.1` |
| `--voice` | Apply voice processing during the cut |
| `--crf` | `15` |
| Example `--drop` | `"94.3-98.8"` |
| Example `--teaser` | `"209.1-216.05"` |

The minimum silence threshold must never go below `0.8 s` in the original long-form master.

Each retained breathing pause has approximately half a second because `0.25 s` is retained at each side. Every cut receives a `0.1 s` picture dissolve with an audio crossfade.

`--drop` is intended for retakes and repeated sentences. It can also exclude everything outside a requested section.

`--teaser` copies a line to the beginning. The original occurrence remains in the body. A title card covers the join.

Output files:

- `work/<project>/cut.mp4`
- `work/<project>/cut.mp4.edl.json`

The EDL maps source ranges to positions in the cut and flags the teaser. Graphics may span edit points to conceal them.

The document rejects alternating `100 % / 108 %` framing on every cut.

**Recorded results**

- First job: `0.6 s / 0.15` settings, `49` hard cuts in `2 minutes`, rejected.
- Second job: `29` cuts, `431.8 s` retained from `450.9 s`, with dissolves.

### Stage 5 — Voice processing

The long-form chain is applied once:

```text
highpass=f=75
afftdn=nr=10:nf=-45
acompressor=threshold=-20dB:ratio=3:attack=8:release=120:makeup=2
loudnorm=I=-14:TP=-1.5:LRA=9
```

Target `−14 LUFS` integrated and true peak `≤ −1.5 dBFS`.

Job 2 measured `−14.8 LUFS`, peak `−1.4 dBFS` before graphics.

### Stage 6 — Transcribe the cut again

- Re-run Whisper on `cut.mp4` with `-osrt`.
- All graphics timings now refer to the cut video.
- Correct mishearings in the `.srt`.
- Use Roman Hinglish.
- Segment timestamps of `±0.3 s` are considered sufficient for subtitles.
- For graphics linked to individual words, use `-ml 1 -sow` over `12 s` windows.
- If a window loops or is empty, use cue times and a boosted rerun.
- The demonstrated recovery window is `-t 8` with `volume=4dB`, once with `-l hi` and once with `-l en`.

Long-form does not use continuous burnt-in word-by-word captions.

### Stage 7 — Allocate graphics and camera changes

| Element | Frequency | Length |
|---|---|---|
| Cold-open hook | Once | First 10–20 s |
| Title card | Once after hook | 2–3 s |
| Lower third | Once in first minute | 4 s |
| Chapter card | Each new section, every 1–3 min | 1.5–2 s |
| Key-term callout | When introducing a term, number or name | 2–4 s |
| List builder | During an enumerated list | Grows with speech |
| Half-screen explanation panel | Each explanation taking more than ~15 s | 20–60 s |
| Small fact or verdict card | Single fact, number or verdict | 5–20 s |
| Crop change | Chapter boundary or panel/card entering or leaving | 1.0 ↔ ~1.06 |
| Slow push | Every stretch between crop changes | +2 % over the stretch |
| Recap and end card | Once | 5–8 s |

The document gives two different general change intervals, `15–30 s` and `20–40 s`, discussed in Section 6.

The spoken audio continues under graphics.

**Explanation panels**

- Cream panel approximately `890 px` wide.
- Speaker remains visible at crop `1.0`.
- All tiles, columns, nodes, rows and the conclusion are present from frame 1.
- Initial opacity `≈ 0.2`.
- Each part illuminates with a `0.2 s` fade at its spoken time.
- The layout never shifts while being explained.
- Fill to approximately `90 %` of the panel height.
- No blank bottom band.
- End with the speaker's conclusion or question, highlighted in lime.

Examples recorded from the second job:

- Three existing resources → arrow → question → job offer and salary.
- A `30-day` calendar against a clock sweeping `one hour`.
- Four-node flow, `24-hour` bar and four ticks, followed by manual-versus-AI lists.
- Conversation, usage bar reaching a red limit, quotation and closing equation.

**Other graphics**

- Small fact cards use a white/cream surface, ink border and a dashed placeholder for a later answer or stamp.
- Side text uses thin white statements and one lime Instrument Serif Italic punch line.
- Earlier lines dim to `40 %` when the conclusion lands.
- Chapter band enters from the left along the bottom, with a Geist Mono part tag and Inter Tight 800 title. Entrance `0.4 s`, hold `≈ 3 s`, exit `0.3 s`, soft whoosh `≈ .18`.
- Full-screen cream title card lasts `3 s`.
- Lower third is an ink pill, bottom-left, with Figtree 700 name and Geist Mono caps topic.
- List and poll options are all present initially. The spoken item illuminates.
- Recap uses `4–5` takeaways and a subscribe pill in the recipe.
- Camera crop is `1.0` while a left-side panel/card is visible, `≈ 1.05–1.08` otherwise.
- Every uninterrupted camera stretch receives a `+2 %` push, centered on the face.
- Job 2 recorded `18` crop changes in `7 minutes`.

### Stage 8 — Compose and render

The original long-form master describes two routes.

**Route A — transparent graphics over the cut**

Render individual compositions as transparent WebM files, such as:

```text
work/<project>/gfx/callout_03.webm
work/<project>/gfx/chapter_02.webm
```

FFmpeg overlays them at their timestamps. The example uses offsets `42.30` and `95.10` seconds, `overlay=eof_action=pass`, `libx264`, `-crf 17`, `-preset slow`, `yuv420p` and copied audio.

Every alpha-WebM input needs `-c:v libvpx-vp9` before its `-i`. Effects are mixed with `adelay` and `amix` or omitted.

**Route B — complete HyperFrames project**

Use `cut.mp4` as the base, with a single root timeline containing graphics and tightly synchronized animation. This is the route documented as used for both completed jobs.

Recorded performance:

- Output `7:16`.
- `13,092 frames`.
- `1920x1080`.
- Roughly `three minutes` rendering on the Mac, inferred from file timestamps.
- `-q delivery` produced `480 MB`, approximately `8.8 Mbit/s`.
- A smaller `720p` review copy is suggested.
- Animated `filter: blur()` triggers a fallback from fast capture to screenshot capture.
- For longer videos the document prefers opacity/position-only entrances.
- Two renders must never share a log file.

### Stage 9 — Sound

- Voice remains the primary mix.
- SFX only on chapter bands, panel entrances and stamps.
- Normal volume `.15–.25`.
- Stamps `≤ .4`.
- Recorded example `22 sounds in 7 minutes`.
- Optional licensed or creator-supplied music `≈ −28 LUFS` under speech, up to `−20` under cards.
- The original master states that no track was available.

### Stage 10 — Review and deliver

- Snapshot each panel just after arrival, mid-way and fully lit.
- Snapshot every card and type block.
- Check for blank areas, overflow, clipped lists, face coverage and differences from the transcript.
- Inspect the actual MP4 with `fps=1/10,scale=320:-1,tile=8x8`.
- Check audio/video duration, loudness, and lip sync near the start, middle and end.
- Increase `--pad` if word endings are clipped.
- Deliver the MP4 and `.srt`.
- Provide final length, seconds removed, chapter timestamps, unverified audio and music status.
- The original master specifies Hinglish.
- Select `2–3` standalone `8–15 s` moments for additional reels, with source timestamps.

The suggested narrative structure is hook `0–20 s`, promise over the next `10–20 s`, one idea per chapter, then `3–5` recap points and an end card or next-video prompt.

## 1.5 The kit's alternative long-form workflow

Sources:

- `kit/skills/longform-explainer/SKILL.md`
- `kit/skills/longform-explainer/references/plan-reference.md`
- `kit/skills/longform-explainer/examples/plan.example.json`

The kit accepts `1–20 minutes` of landscape Hindi, Hinglish or English video.

The automatic entry point is `kinoedits/kino edit "VIDEO"`. The custom-plan workflow starts with `--plan-only` and ends with `--from-plan`. Transcript corrections use `--from-transcript`.

### Generated variations

| Theme | Intended subject |
|---|---|
| Cream | General |
| Midnight | Tech/AI |
| Money | Finance |
| Kitchen | Food/home |
| Power | Fitness/success |
| Story | People |

The kit also names stat blocks, rings, giant numbers, serif/bubble/boxed questions, chips, cards, boxed or underlined lines, flip-number chapters and animated coin, globe, clock, chart, rocket, phone, bulb and heart objects.

### Manual kit stages

| Stage | Files and controls |
|---|---|
| 1. Cut | `kit/scripts/jumpcut.py` → `work/NAME/cut.mp4`, `--noise -30 --min-silence 1.0 --pad 0.25 --xfade 0.1 --voice --crf 15` |
| 2. Transcribe | `kit/scripts/transcribe.py` → `work/NAME/transcript.txt`, `transcript.json` |
| 3. Locate speaker | `kit/scripts/longform.py guide` → `work/NAME/guide.jpg` |
| 4. Plan | `work/NAME/plan.json` |
| 5. Validate | `longform.py check` with transcript, repeat until `PLAN OK` |
| 6. Build | `longform.py build` → `hyperframes/NAME`, then HyperFrames `0.10.33` check |
| 7. Inspect | `longform.py times` provides snapshot times and contact sheets |
| 8. Render | `Edited-video/NAME.mp4`, then `kit/scripts/review.py` → `work/NAME/review.jpg` |
| 9. Report | Location, duration, seconds removed, chapters, unheard audio, music and fact-check status |

The manual kit prohibits writing HTML, CSS or FFmpeg commands directly. Its editable artifact is `plan.json`. An `ERROR` stops progress until its `FIX:` is addressed.

Words are shown as `time:word`, for example `57.6:infra`. The transcript has a `SENTENCES` section and may have a `PROBLEMS` section. No word-timed graphics are permitted during identified problem stretches.

### Speaker-position logic

`guide.jpg` contains two yellow dividing lines.

| Speaker | `panel_side` | `type_side` |
|---|---|---|
| `left` | `right` | `right` |
| `center` | `left` | `right` |
| `right` | `left` | `left` |

The reference alternatively allows exact fractional coordinates, such as `{"x": 0.60, "y": 0.46}`.

A panel, card, chapter band and lower third use the panel side. `say` uses the type side. Two elements must not occupy the same side simultaneously.

### Plan event limits

All times are seconds in the **cut** video. `events` must be sorted by `at`, apart from the closing recap.

| Event | Timing | Required limits |
|---|---|---|
| `say` | ≥ 2 s, typically 3–10 s | 1–6 lines, 2–4 words per line. `small` ≤ 30 characters, `big` ≤ 20, `accent` ≤ 19. At most one accent per block. |
| Opening `say` | First 5–10 s | Typically 2–4 lines |
| `title` | 3 s | `line1` ≤ 16, `line2` ≤ 16, optional `accent` ≤ 20 |
| `chapter` | 3.8 s automatically | `title` ≤ 24, numbered 1, 2, 3… |
| `card` | ≥ 4 s, typically 5–15 s | `tag` ≤ 32, `heading` ≤ 60, optional `text` ≤ 90, optional `stamp.text` ≤ 16 |
| `panel` | ≥ 12 s | `tag` ≤ 32, 2–4 rows |
| `recap` | After video, described as last 5 s | `heading` ≤ 28, 2–5 points, each ≤ 52. No `at`. |

### Panel row limits

| Row | Content | Limits |
|---|---|---|
| `tiles` | Icon, label and time | 2–3 items, label ≤ 22 |
| `question` | Text and time, optional marker and marker time | Text ≤ 70 |
| `stat` | Value, time, optional tag and subtitle | Value ≤ 14, tag ≤ 34, subtitle ≤ 40 |
| `compare` | Left and right title, icon, value, subtitle, time and optional visual | Title ≤ 18, value ≤ 12, subtitle ≤ 24. Optional winner and winner time. |
| `flow` | Timed icon/label nodes and optional note | 3–4 nodes, label ≤ 18, note ≤ 28 |
| `lists` | Left/right tag, tone and timed items | 1–4 items, tag ≤ 18, item ≤ 44. Tones `bad` or `good`. |
| `chat` | Timed speaker bubbles | 1–3 bubbles, text ≤ 70, speakers `them` or `me` |
| `quote` | Text and time | Text ≤ 70 |

The comparison visual is a `30 days` calendar for days, weeks or months, or a clock sweep for minutes and hours. For other units it is omitted.

The documented row combinations are:

- `tiles + question + stat`
- `compare` with visuals plus `question`
- `flow + lists`
- `chat + quote + stat`
- `question + tiles + lists`

The panel-height error example gives `950 px` available.

The guide warns about bare-screen gaps over `25 s`. A panel that stays dim too long should begin approximately `1 s` before its first spoken row. For text hitting the speaker, it suggests `2–3` words per line, changing `big` to `small`, and limiting centered-speaker `say` blocks to `3 lines`.

### Kit icon list

The reference names 21 icons:

`book`, `bulb`, `chart`, `chat`, `check`, `chip`, `clock`, `code`, `cross`, `gear`, `globe`, `hand`, `lock`, `money`, `news`, `people`, `person`, `phone`, `rocket`, `server`, `star`.

### Example plan

`kit/skills/longform-explainer/examples/plan.example.json` contains:

- Speaker at `(0.6, 0.46)`, type right, panel left.
- Opening `say` from `0.0` to `6.8`, lines at `0.1`, `1.5`, `3.2`, `4.0`.
- Title at `6.87`, duration `3.0`.
- “Quick question” panel `17.0–43.8`, using question, tiles and lists at `18.4`, `22.9`, `24.5`, `31.1`, `37.9`.
- Chapter 1 at `44.2`.
- Second `say` block `46.0–56.9`, lines at `46.4`, `47.5`, `48.5`, `50.3`, `52.6`, `56.0`.
- “Logic check” panel `57.0–92.6`, with tiles at `57.6`, `62.2`, `71.5`, question at `73.9`, marker at `77.6`, statistic at `83.6`.
- The example statistic is “2 lakh USD”.

The opening block contains two accent lines, contrary to the reference's one-accent limit.

---

# 2. Inventory of all 24 Claude skills

The following classifications describe the state of the documentation.

- **Finished** means a usable procedure or recipe is specified, with an implementation path or documented example.
- **Partly specified** means an important operation, validation step or implementation remains unresolved.
- **Sketch** means the file primarily delegates elsewhere or gives a proposal without a self-contained implementation.

These classifications do not certify that the implementation works.

For all 14 automatic visual styles, the common toolchain is `kinoedits/kino`, the corresponding `kinoedits/scripts/styles/<style>.py`, FFmpeg, local Whisper, HyperFrames `0.10.33` and GSAP. Each repeats the automatic processing, transcript correction and hand-tuning procedure described in Section 1.

The graphics-only assessments below distinguish the documented composition from what could be reused in a narration-led video.

## 2.1 `reel-edit`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-edit/SKILL.md` | Complete 1080x1920 reel | Raw Hinglish talking-head clip | Sketch as a standalone file, finished through `skills.md` |

An eight-line routing file. It directs the editor to the root `skills.md`. It has no independent visual recipe, timing system or implementation. The referenced master supplies the style chooser, transcription, cutting, captioning, grading, compositing, sound and review process. It assumes a filmed speaker.

## 2.2 `longform-explainer`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/longform-explainer/SKILL.md` | Long-form explainer, clean voice, soft cuts, graphics and SRT | 3–20 min Hinglish talking-head recording | Sketch as a standalone file, finished through the root document for Route B |

Another eight-line routing file. It points to `skills-longform.md`. The associated kit version adds the JSON planning system documented in Section 1.5. Its original composition depends on a filmed person, with graphics beside them. Full-screen titles, charts, diagrams and recaps could be reused with narration alone. The named tools include FFmpeg, whisper.cpp, Python `jumpcut.py`, HyperFrames, GSAP and the kit's planning and review scripts.

## 2.3 `hook-finder`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/hook-finder/SKILL.md` | Ranked shortlist of reel candidates with source timestamps and suggested styles | Long recording, complete transcript, footage for picture inspection | Finished |

Produces a decision table, without editing a clip itself. It reuses `work/raw/tr_hi.json` when available, otherwise uses FFmpeg mono `16000 Hz` extraction and Whisper `ggml-large-v3-turbo.bin`, `-l hi -mc 0 -et 2.2 -ojf -np`. Segment timing is `±0.3 s`. Candidate length `8–15 s`, up to `30 s` for a mini-story. It checks `3–4` frames per candidate, first `2 s` hook strength, clean breath boundaries using `-32dB:d=0.12`, and `~0.1 s` tail room. It ranks the best `3–6` and supplies an automatic reel hand-off. Its style suggestion table contains 14 styles and excludes proof-explainer.

## 2.4 `hook-edit`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/hook-edit/SKILL.md` | Reference-style first 3–6 seconds | Filmed speaker, timed speech, real photograph, official art or headline | Finished as a manual recipe |

Derived from Oct-cyberattack, `Video-22820.mp4` and `Video-34723.mp4`, studied at `4 fps` on `2026-12-13`. Speaker visible from frame 0, striking real image in the top panel, captions from the first word, and a white `#fff` title strip with radius `6`, padding `10×22`, black Inter Tight 800 `~54 px`, `3–6 words`, center `≈ y 640`. The top-level strip starts around `y ≈ 600`. First key-word cut `1.5–3.6 s`, one soft pop, no impact. Leave `2–3 frames` before speech. The panel clips at `640 px`. The named implementation is `work/take2-ref/build.py`, using an overflow-hidden image wrapper with negative `top`. This opening depends on a filmed face.

## 2.5 `hinglish-captions`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/hinglish-captions/SKILL.md` | Roman Hinglish word timings, burnt-in caption groups and SRT | Speech audio, transcript, mouth frames for manual verification | Finished |

Uses FFmpeg, Whisper `ggml-large-v3-turbo.bin`, `astats`, Python RMS analysis and the captions composition. It specifies `-32dB:d=0.12`, `~20 ms` RMS windows, `~0.2–0.3 s` short words, `2–5` words per group, `~0.04 s` group lead, `2–4` key words, upcoming opacity `≈ .25`, illumination `0.16 s`, minimum sizes `56/34/28 px`, and chest placement `y ≈ 1370–1510`. It can generate captions for a narration-only video. The mouth-verification procedure requires a speaker. The full spelling rules are in Section 3.3.

## 2.6 `subject-cutout`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/subject-cutout/SKILL.md` | Clean transparent VP9 video | Filmed subject, graded source, removable background | Finished manual procedure with clip-specific repair |

Uses HyperFrames `remove-background --quality best`, FFmpeg, `libvpx-vp9`, alpha extraction, morphology, chroma separation, `maskedmerge`, `alphamerge` and CSS mask gradients. The numerical repair and encode settings are in Section 1.3, Stage 6. It references `work/clean_matte.sh` and produces `work/NAME/subject.webm` automatically. It has no role in a graphics-only video unless an existing filmed or photographed subject is being composited.

## 2.7 `reel-sound-design`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-sound-design/SKILL.md` | Clean voice, synchronized effects, measured final mix | Voice recording, visual-event timings, local SFX library, optional licensed music | Finished |

Uses FFmpeg `afftdn`, `acompressor`, `loudnorm`, `astats`, `ebur128`, HyperFrames audio analysis and timed `<audio>` clips. The voice chain, exact transient offsets, volumes, peak limits and music levels are recorded in Sections 1 and 3.5. It works with both talking-head and graphics-only narration. The document explicitly limits audio checking to measurements.

## 2.8 `proof-inserts`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/proof-inserts/SKILL.md` | Article cards, highlighted quotations, verdict stamps, real media, numerical pull-outs and screen recordings | Genuine evidence, relevant spoken claim, source details and usage rights | Partly specified, explicitly unrendered and unapproved |

Based on `reference/In October 2026…mp4`. Uses screenshots, real photos or clips, `/media-use`, HyperFrames, GSAP and wrapper transforms. Article card radius `24 px`, tilt `2°`, slow push `1 → 1.04`. Yellow `#f5e04a` marker sweeps over `0.3 s`, surrounding text dims to `50 %`. Red `#e5484d` stamp at `−6°`, Geist Mono or Inter Tight caps, `2–3` words, scale `1.6 → 1` over `0.14 s`. Standard entrance `0.35–0.45 s`, `expo.out`, exit `0.2 s`. Evidence remains `2–5 s`, or `1.5–3 s` for a full-screen cinematic cutaway. `whoosh-short` at `≈ .2`, soft impact or click on stamps, silent highlight wipe. Usable with graphics and narration alone.

## 2.9 `video-qa`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/video-qa/SKILL.md` | Technical and visual QA report with failures and outstanding limitations | HyperFrames project, rendered MP4, transcript, optional matte and intended timings | Finished |

Uses HyperFrames `check` and `snapshot`, FFmpeg contact sheets and `ebur128`, and FFprobe. Checks reel `1080x1920`, long-form `1920x1080`, H.264 `yuv420p`, constant `30 fps`, AAC `48 kHz`, stream durations within one frame, peak `≤ −1 dBFS`, text `≥ 28 px`, readability at `25 %` size, cut boundaries `±2 frames`, no dead frame longer than `~0.4 s`. The complete checklist appears in Section 3.6. Most of it transfers to graphics-only work.

---

## Visual styles

## 2.10 `reel-proof-explainer`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-proof-explainer/SKILL.md` | News, study, launch or technology explainer, 45 s–3 min | Filmed speaker, timed transcript, verified primary sources, screenshots and genuine footage | Finished manual style, approved 2026-12-13 |

Sample `Edited-video/take2-reference-style.mp4`, `98 s`, GPT-6.3 Astra explainer. Project `hyperframes/take2-ref`, implementation `work/take2-ref/build.py`. The style alternates the speaker, a light explanatory panel and full-bleed real material. It has no documented automatic `--style` identifier. **The documented look depends on a filmed speaker.** Its diagrams, evidence cards and highlighter could form a graphics-and-narration video without the face, using a different layout.

**Composition and timing**

- Canvas `1080×1920`, `30 fps`.
- Target `~60 %` panel, `~25 %` face-only, `~15 %` full-bleed footage.
- Something changes every `1.5–3 s`.
- Real footage runs `2–5 s`.
- Panel `#f3f2ee`, top `640 px`.
- Speaker moves down `280 px` while the panel is present.
- Captions move down `150 px`.
- Positions snap back by hard cut.
- Line icons `60–90 px`.
- Diagram text `26–36 px`.
- White nodes with `2 px` ink border, radius `16`, `26 px` labels.
- Geist Mono `22 px` caps, muted `#8a877e`.
- Connectors `3 px`, dashed for spending/flow, solid for direct relationships.
- Red `#e5484d` reserved for negative states.
- Element pop `back.out 0.32 s`, or `y 14 → 0` over `0.3 s`.
- One evolving diagram per idea. The example changes `30 s` to grey and introduces `24 h`.
- Camera `1.06–1.08` on `2–3` turn words, release `0.6 s`.
- Full-bleed scrim from `55 %` to `74 %` black `.78`.
- A top-level `<video>` is required for footage over the composition.

**Captions**

Figtree 700 `64 px`, white, no box, `y 1520`, groups `≤ 3 words / ≤ 20 chars`, breaking on punctuation and pauses `> 0.3 s`. First word full opacity, remaining words `.45 → 1`. Shadow:

```text
0 2px 6px rgba(0,0,0,.55), 0 0 24px rgba(0,0,0,.35)
```

**Source capture and highlighting**

Uses WebSearch, the in-app browser, browser screenshots and programmatic row measurement through FFmpeg grayscale pixels.

- Browser zoom `1.9`, or `2.2` for charts.
- Initial locating screenshot scale `.5`.
- Target capture width `≥ 700 px`.
- Text rows identified by runs containing `> 3` ink pixels.
- Words separated by column gaps `≥ 7 px`.
- Highlight boundaries snap to whole words.
- Dark-page screenshots inverted with `invert(1) hue-rotate(180deg)`.
- White screenshot card with small black source pill.
- Highlight `#ffe24a`, multiply blend, `scaleX 0→1` over `0.45 s`.
- Start `0.05 s` before the matching spoken word.
- `2–4` highlights per card.
- Number example `67.3% → 78.5%`, last value highlighted.

Whisper uses `full16k.wav`, `-l <en|hi> -mc 0 -t 4 -ml 1 -sow -ojf -of words`. A `FIX` map repairs proper nouns. Word anchors use `at(word, after)`.

**Sound and review**

- Pop `.2–.25`, soft click `.22`, short whoosh `.2`, one sparkle `.18`.
- No impacts or risers.
- Original synthesized bed at `112–118 BPM`, energetic mood.
- Bed `volume=0.22`, `highpass=40`.
- Voice-keyed sidechain threshold `.04`, ratio `4`, attack `15`, release `350`.
- `amix`, then `loudnorm I=-14:TP=-1.2:LRA=9`.
- Target `−14 LUFS`, peak `≤ −1.2 dBFS`.
- Actual MP4 sampling `fps=1/3.5`.
- Phone preview `720p`, `crf 28`, because the master is reported as `> 30 MB`.

## 2.11 `reel-explainer-split`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-explainer-split/SKILL.md` | Cream top-panel teaching diagrams with talking head below | Filmed speaker, transcript, explanatory beats, no cutout | Finished, approved 2026-12-11 |

Automatic style `explainer`, implementation `kinoedits/scripts/styles/explainer.py`, template `hyperframes/v1-explainer`. References include the October cyberattack video, `Video-22820.mp4` and `Video-34723.mp4`. **The split-screen composition depends on a filmed speaker.** The explanatory panel can be expanded into a narration-only graphics system.

- Cream paper `#f2f0e8`, ink `#141414`, lime `#d8f23c`, red `#e5484d`.
- Panel occupies top `640 px`, footage occupies lower `1280 px`.
- Footage wrapper shifts up `~250 px`.
- `compositions/panel.html` at z `3`, captions at z `4`.
- White cards with `3 px` ink border, `18–24 px` radius.
- Lucide-style line icons, `2.5–3 px`, round caps.
- Inter Tight 800 headline.
- Geist Mono 500 `28 px` caps tags.
- Figtree 700 `60 px` ink captions at `y ≈ 514`.
- One diagram per sentence. Example battery/bar drains `100 → 8 %`, receives red “DUMB” stamp, then refills to `100 %`.
- Entrances scale `.8→1`, opacity, `back.out(1.6)` or `expo.out`, `0.3–0.45 s`.
- Arrows and bars grow from the left by `scaleX`.
- Counters use a clock tween and direct `paint()` call.
- Outgoing beat blurs and fades over `0.18 s`.
- Camera example origin `560px 900px`, setup `1.05`, punch `1.13`, later punches `1.07–1.09`.
- No empty panel over `~0.4 s`.
- Captions `2–5` words, opacity `.26 → 1`, lime key-word marker.
- Riser `.16`, bass impact `.34`, pop `.32–.4`, whoosh `.24–.3`, click `.6`, sparkle `.2`.

## 2.12 `reel-cinematic-text-behind`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-cinematic-text-behind/SKILL.md` | Giant gold words behind the head, glass chips and reflective type interlude | Graded filmed speaker, matching blurred plate, clean subject cutout, transcript | Finished, approved 2026-12-11 |

Automatic style `cinematic`, implementation `kinoedits/scripts/styles/cinematic.py`, template `hyperframes/v2-cinematic`, reference `reference/aurora.mp4`. Uses `hook_cine.mp4`, `hook_bg.mp4` and `subject.webm`. **The defining text-behind-head treatment depends on a filmed, isolated subject.** The full-screen typographic interlude can stand alone with narration.

- Back to front: blurred video with audio → shade → SVG HUD ring and rotating wedge → giant words → cutout → scrim/flash → chips → interlude → captions.
- Camera origin example `545px 430px`.
- Background `#08080a`, warm gold glow.
- League Gothic caps `350–510 px`.
- Gradient `#fffdf6 8% → #f6e7c2 48% → #c79a4c 96%`.
- One giant word at a time. Head covers the middle third.
- Words must clear edges at scale `1.1`.
- Scale and blur-to-sharp entrance `0.25 s`, `expo.out`.
- Dark glass pills, Inter `28 px`, gold or green dot, template position left `30`, top `610`.
- Captions `y ≈ 1372`, Inter 700 `35 px` wide-tracked cream caps, unspoken `.34`.
- Emphasis Instrument Serif Italic `118 px`, `#fff1cf`.
- Camera `1 → 1.04`, punch `1.1–1.12`.
- White flash `2 frames`, `~12 %` opacity.
- Reflective interlude `1.5–2 s`, glow layers inset `−240 px`, iris radius `40 → 1200 px` in `0.18 s`, iris close and opacity fade.
- No separate captions during the interlude.
- `whoosh-short` per giant word, `impact-bass-2` swell with peak `1.986 s` into the file, `impact-bass-1` on final punch, chip pops, interlude whoosh.

## 2.13 `reel-3d-backdrop`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-3d-backdrop/SKILL.md` | Interactive-looking 3D metaphor on a glowing stage behind the speaker | Clean filmed cutout, separate voice, timed transcript, one object with two meaningful states | Finished, approved 2026-12-11 |

Automatic style `threed`, implementation `kinoedits/scripts/styles/threed.py`, template `hyperframes/v3-3d`, reference `reference/spiral.mp4`. **The documented layout includes a filmed subject.** The Three.js scene, animated object, UI cards and numerical display could operate as an independent graphics-and-narration video.

- Three.js `0.184.0`, alpha off, ACES tone mapping, exposure `1.15`, PMREM studio environment.
- Three.js canvas z `1`, glow words z `2`, subject z `3`, UI z `5`, captions z `6`.
- Speaker left `119`, top `422`, size `842x1498`.
- Bottom and right mask fades, right edge `#000 89% → transparent 99%`.
- Separate voice track.
- No `requestAnimationFrame`.
- `stage.render(t)` is driven by a linear GSAP clock and invoked once at build.
- Readiness uses `window.__hf.buildReady["main"]`.
- State, shake and spin are pure functions of time.
- Battery example has `5` emissive cells, glass capsule, transmission `≈ 1`, metal cap, metalness `1`, roughness `.28`, two orbit rings, glow sprite and point light.
- Battery drains `100 → 8 %`, then recharges.
- State `health = smoothstep(.18,.5,level)`.
- Red `#ff4a36` through lime `#9dff1f`.
- Emissive intensity `≈ 0.04 + 1.15·fill`.
- UI glass cards use perspective `900`, rotationY `±14–18°`, rotationZ `±2–3°`.
- UI and object share the same `level()` function.
- Search typing, switch and checklist are clock-driven.
- Instrument Serif Italic glow word `330 px`, top `≈ 414`.
- Captions at `y ≈ 1508`, Figtree 600 `60 px`, emphasis Instrument Serif Italic `92 px`, lime `#dcff8f`, unspoken opacity `.24`.
- Impact and shake on empty, typing onset `0.454 s`, UI whoosh, recharge riser, sparkle at `100 %`.
- Stated render time about `a minute per 10 s`.

## 2.14 `reel-editorial-type`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-editorial-type/SKILL.md` | Cream editorial page with moving footage card and large word-built typography | Spoken transcript and small footage card, no cutout | Finished, kept 2026-12-11 |

Automatic style `editorial`, implementation `kinoedits/scripts/styles/editorial.py`, reference `reference/explainer.mp4`, sample `Edited-video/v4-editorial.mp4`, template `hyperframes/v4-editorial`. **The typography can carry a graphics-only narration video.** The documented version also includes a small moving video card.

- Cream vignetted page `#f6f1e7`, ink `#1a1613`, coral `#d9694a`, yellow marker `#f5cf6b`.
- Footage card `~3:4`, approximately `420x540 px`, radius `28 px`, tilt `−3° to +3°`.
- Card moves right → left → center in the top third.
- Inter Tight 800 `92–120 px`, tracking `−0.03em`, line-height `1.0`.
- Instrument Serif Italic emphasis at the same size.
- Figtree 500 `34 px`, `60 %` ink lead-in.
- One or two marker words, plus hand-drawn SVG circle, underline or arrow.
- Words appear individually with opacity `0 → 1`, `y 18 → 0`, `0.18 s`, `power3.out`.
- Marker `scaleX 0 → 1`, `0.22 s`.
- SVG strokes use a clip-path wipe or scaleX mask. `stroke-dashoffset` is conditional on passing lint.
- Card movement `0.5 s`, `power3.inOut`, tilt change `2–3°`, once per sentence.
- No camera punches or flashes.
- The typography contains every spoken word and replaces the separate caption track.
- `click-soft ≈ .4`, `whoosh-short ≈ .15`, no impacts or risers.

## 2.15 `reel-retro-poster`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-retro-poster/SKILL.md` | Saturated changing poster backgrounds, oversized circus type and subject cutout | Warm-graded filmed cutout and punchy transcript | Finished, kept 2026-12-11 |

Automatic style `retro`, implementation `kinoedits/scripts/styles/retro.py`, reference `reference/retro.mp4`, sample `Edited-video/v5-retro.mp4`, template `hyperframes/v5-retro`. **The main composition uses a filmed cutout.** One full-pattern, typography-only phrase is explicitly part of the recipe, so the poster language could be extended to narration-only work.

| Pattern | Specification |
|---|---|
| Sunburst | 24 rays, orange `#f2a01f`, yellow `#f7c948`, rotation `6°/s` |
| Target rings | Red `#d3261f`, cream `#f3ead6`, scale `1 → 1.06` |
| Checkerboard | Red/cream, `~180 px` tiles, rotation `8°` |
| Barber stripes | `25°`, blue `#1c3fa8`, red, yellow, cream, horizontal drift |
| Halftone | `22 px` dot grid, magenta `#d8336f` |
| Spotlight | Royal blue `#1637b0` or bottle green `#1f6b3a` |

Patterns are deterministic CSS gradients, changing once per sentence, with no consecutive repeat. Layers are pattern → poster words → cutout → captions → vignette and static FFmpeg-generated grain PNG at `6–8 %` opacity with overlay blending.

Anton or League Gothic caps `260–420 px`, `scaleY 1.25`, shadow `6px 8px 0`. Kicker `70–90 px`, Instrument Serif Italic script substitute `80–110 px`, cream condensed caps captions `34–38 px`, `y ≈ 1700`.

Backdrop hard cut with `3-frame` scale `1.08 → 1`. Poster drop `y −120 → 0`, `scaleY 1.5 → 1.25`, `back.out(2)`, `0.28 s`, optional letter stagger `0.02 s`. Subject wobble `±1.5°`. Pops, short whooshes and bass impact at `.35–.5`. Matte inspection uses red and yellow.

## 2.16 `reel-paper-collage`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-paper-collage/SKILL.md` | Documentary collage with torn paper, photographic cutouts, maps and charts | Transcript, 2–5 pictures per collage or drawn substitutes, optional filmed speaker | Finished design, asset sourcing remains job-specific |

Automatic style `collage`, implementation `kinoedits/scripts/styles/collage.py`, reference `reference/vox-collage.mp4`, sample `Edited-video/v7-collage.mp4`, template `hyperframes/v7-collage`. **Directly adaptable to graphics and narration.** The collage plays full screen over continuing voice. A speaker can appear between collages in a paper-framed cutout or taped photo card.

- Warm paper `#e9e2d3` with low-opacity grain.
- Playfair Display 800–900, navy `#1f3a6e`, `200–300 px`.
- Cream paper strips, `1 px` shadow, serif labels `30–34 px`.
- Photo outlines `10–14 px` white, plus soft shadow.
- Sky `#a9c9e6`.
- Map land `#ecdcb8`, water `#a8d3d6`, navy route and pin.
- Layers: paper → torn sky/texture → far skyline → hero cutout → near street/clouds → display word → labels.
- Torn SVG or polygon edge with `2 px` lighter thickness strip.
- Map card tilted `3–5°`, route wipe, bouncing pin and sliding label.
- Data cutouts stand on a measured axis at proportional heights.
- Pieces enter back to front over `0.4–0.5 s`, `back.out(1.2)`.
- Camera drift `1 → 1.05`, differential parallax `1–3 %`.
- Transition is a paper sheet wiping over the previous one.
- Collage labels and display type replace captions. Speaker sections use `44 px` ink serif paper strips, `2–4` words.
- `whoosh-short ≈ .2`, pin/chip pops, soft clicks, no bass impacts.

Images must be creator-supplied, licensed through `/media-use`, or drawn in SVG. The source and licence of each image are recorded. Fabricated real-event photographs are prohibited.

## 2.17 `reel-data-story`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-data-story/SKILL.md` | Counting statistics and proportional charts on a dark graph-paper stage | Actual spoken or supplied figures, transcript, optional named source, speaker card or cutout | Finished, kept 2026-12-11 |

Automatic style `data`, implementation `kinoedits/scripts/styles/data.py`, sample `Edited-video/v8-data.mp4`, template `hyperframes/v8-data`. Described as an original channel style. **The chart system can carry graphics and narration alone.** The ordinary layout reserves the lower `45 %` for a speaker.

- Stage `#0d0f12`, graph grid `1 px` white at `5 %`, `60 px` cells.
- Chart and number occupy top `55 %`.
- Speaker appears below in a rounded `4:5` video card or as a cutout.
- Biggest number can occupy the full screen for `1–1.5 s`.
- Lime `#b8ff46`, red `#ff4a36`, neutral `#8a909c`.
- Number Inter Tight 800 `260–380 px`, tabular figures.
- Unit Figtree 600 `44–56 px`, one Instrument Serif Italic descriptor.
- Geist Mono 500 tags `28 px`. Source-tag rule separately specifies `26–28 px`.
- Counter from `0` or prior value, `0.6–0.9 s`, `power2.out`, finishing on the spoken number.
- Bars grow from baseline over `0.5 s`, `expo.out`.
- SVG gauge arc by rotating mask or clip-path.
- Line chart uses a horizontal wipe with a moving endpoint dot.
- Before/after cards transition on “lekin” or “ab”, with arrow and delta chip. Example `+212 %`.
- “7 out of 10” uses ten icons with seven filled.
- Chart finishes within `0.6 s` after its number.
- One camera punch at `1.06` for the headline number.
- Old chart becomes a chip at scale `.3`, opacity `.6`, or fades over `0.18 s`.
- Figtree 700 `56 px` white captions, lime emphasis, with an already displayed large number omitted from the caption.
- `2–4` soft ticks, landing pop, headline bass impact, short whoosh between charts.

One real number per beat. No invented or rounded statistics, decorative fake charts or fabricated source tags.

## 2.18 `reel-neon-marquee`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-neon-marquee/SKILL.md` | Cool monochrome footage with electric-blue scrolling words behind the head | Matching filmed base and clean cutout, word timings | Finished reference clone, kept 2026-12-11 |

Automatic style `marquee`, implementation `kinoedits/scripts/styles/marquee.py`, reference `reference/eclipse.mp4`, sample `Edited-video/ref-eclipse.mp4`, template `hyperframes/v9-eclipse`. **The documented effect depends on a filmed subject occluding the marquee.**

Base and cutout receive identical FFmpeg grading, with alpha extracted and remerged for the cutout:

```text
eq=saturation=0.22:contrast=1.08:brightness=-0.03
colorbalance=bs=0.06:bm=0.03:rs=-0.02
```

Outputs `hook_mono.mp4` and `subject_mono.webm`.

- Camera layers: base with audio → tint → marquee → cutout. Chips and captions remain outside.
- Blue `#1f5bff`.
- Glow `0 0 22px rgba(46,104,255,.9), 0 0 70px rgba(46,104,255,.55)`.
- Inter Tight 800 caps `196 px`, `scaleX 1.12`, top `≈ 176 px`, spacing `.36em`, `7` copies.
- Track starts `x: 36`, scrolls left at `190 px/s`, linear.
- Band in/out through `blur(26px)` in `0.14–0.2 s`.
- Top tint `180deg`, `rgba(10,22,70,.46)` to transparent `60%`.
- Chip `rgba(10,14,30,.82)`, `2 px` border, Figtree 600 `32 px`, `40 px` blue dot, `2–3` lowercase words.
- Caption plate `rgba(6,9,20,.8)`, radius `20`, Figtree 700 `66 px`, `y ≈ 1452`.
- Key word Instrument Serif Italic `78 px`, `30 px` box glow.
- Groups `1–3` words, later-word opacity `.3`.
- Camera `1 → 1.04`, punch `1.11`.
- Short whoosh on bands, chip pops, `impact-bass-1` on punch.

## 2.19 `reel-lime-billboard`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-lime-billboard/SKILL.md` | Natural footage with one large lime lowercase word behind the head | Filmed base, matched clean cutout, timed transcript | Finished reference clone, kept 2026-12-11 |

Automatic style `billboard`, implementation `kinoedits/scripts/styles/billboard.py`, reference `reference/billboard.mp4`, sample `Edited-video/ref-billboard.mp4`, template `hyperframes/v10-billboard`. **The defining layering depends on a filmed subject.** There are no chips or interludes.

- Layers: natural graded base with audio → top shade → word clips → cutout.
- Lime `#c9f26c`, glow `0 0 60px rgba(201,242,108,.28)`.
- Inter Tight 800 lowercase `230–350 px`, tracking `−0.045em`, top `≈ 136 px`.
- Approximate fit `6 letters ≈ 300 px`, `8 letters ≈ 230 px`.
- Lead-in Figtree 500 `46 px` white, top `≈ 92 px`.
- Lower caption Figtree 500 `50 px`, `y ≈ 1456`, secondary lime word Inter Tight 800 `104 px`.
- Top shade `180deg`, `rgba(8,14,6,.5)` to transparent `55%`.
- Entrance opacity `0 → 1`, `x −90 → 0`, blur `28px → 0`, `0.24 s`, `power3.out`.
- Exit `x +110`, blur `26 px`, `0.14 s`.
- Punch word enters from scale `1.5`.
- Lead-ins appear from hidden over `0.14 s`.
- Two-part expression such as “your AI” lands in two beats.
- Hair top `≈ y 280`, covering the lower half of the large word.
- Camera `1 → 1.04`, punch `1.1`.
- Short whoosh, bass impact, soft click or pop on lower lime word.

All spoken words are distributed across lead-in, main word and lower caption.

## 2.20 `reel-chrome-layercut`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-chrome-layercut/SKILL.md` | Chrome text behind the head, glass chips, charcoal striped interlude | Warm natural filmed footage, matching cleaned cutout, transcript | Finished reference clone, inherits the cinematic recipe |

Automatic style `layercut`, implementation `kinoedits/scripts/styles/layercut.py`, reference `reference/layercut.mp4`, sample `Edited-video/ref-layercut.mp4`, template `hyperframes/v11-layercut`. **The main composition depends on a filmed subject.** The charcoal interlude is reusable independently.

It inherits the gold cinematic style's layers, League Gothic `350–510 px`, Inter `35 px`, Instrument Serif Italic `118 px`, word timing, camera, chips, iris mechanics and associated sound grammar. Differences:

- Real footage with a light shade.
- Chrome gradient `180deg,#fff 4%,#e2e7ec 30%,#8f99a4 54%,#f6f8fa 62%,#b3bcc5 98%`.
- Blue dot `#59c2ff`, cool captions `#f2f6fb`, cool white flash.
- Charcoal base `#1b1e22`.
- Three background layers inset `−240 px`.
- Stripes at `90deg`, white `.07` over `0–3px`, black `.34` over `3–30px`, white `.03` over `30–46px`.
- Diagonal slice `118deg`, black `.5` through `49.8%`, white `.16` at `50%`, white `.05` at `76%`, black `.2` at `100%`.
- Vignette `700px 900px at 50% 46%`, white `.07` to black `.42`.

Optional elements include a thin white wave, person-icon network with a blue highlight, gauge arc and shoulder-height glass chips. The file names `assets/hook_cine.mp4`, `assets/subject.webm` and `index.html`. A separate sound recipe is absent.

## 2.21 `reel-wine-glass`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-wine-glass/SKILL.md` | Wine-magenta stage, tall glass outline and two thematic interludes | Clean filmed cutout, transcript, separate voice | Finished reference clone, kept 2026-12-11 |

Automatic style `wine`, implementation `kinoedits/scripts/styles/wine.py`, reference `reference/wine.mp4`, sample `Edited-video/ref-wine.mp4`, template `hyperframes/v12-wine`. **The main composition depends on a filmed subject.** Both interludes are explicitly graphics-only while the voice continues.

- Wine backdrop `radial-gradient(74% 52% at 50% 36%, #c01d5c, #8a1244 36%, #47092a 68%, #17040d)`.
- Soft pink head glow.
- Glass frame `616x1250`, radius `96`, `3 px` white border at `42 %`, white gradient `20 % → 2 %`, rocking `±1.2°`.
- Figtree 500 `46 px` white lead-in.
- Inter Tight 800 `132 px`, lowercase, tracking `−0.045em`.
- Dark gold-dot chips and glass tick square.
- Captions Inter Tight 800 `66 px` white lowercase, gold serif-italic key word `#f6c85a`.
- Final isolated word `232 px`.
- Subject left `119`, top `422`, size `842x1498`, masked as in the 3D style.
- Layer order wine → glow → frame/text/chips → end type → speaker → floor → interludes → captions.

Interlude A uses `#0c0206`, red `#ff2f55` neon `9 px` SVG polyline, clip-path reveal, red-arrow glass card and giant white word. Interlude B uses warm tan `#dcc497 → #b29766`, central round object, rings, cream phrase labels, orange serif-italic heading and dark captions.

Speaker opacity becomes `0` in interludes. The punch word is omitted from the caption when already displayed. Pops on frame words, whoosh into interludes, `impact-bass-1` on punch and final word. The frame must contain no fake app screen.

## 2.22 `reel-source-program`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-source-program/SKILL.md` | Side-by-side raw and edited monitors with six editing demonstrations | Raw filmed clip, cleaned cutout, alpha silhouettes, real measured face track, transcript | Finished reference clone, kept 2026-12-11 |

Automatic style `monitors`, implementation `kinoedits/scripts/styles/monitors.py`, reference `reference/Video-72939.mp4`, sample `Edited-video/ref-monitors.mp4`, template `hyperframes/v13-monitors`. **Depends on filmed footage and measured subject movement.** Its core purpose is showing the difference between raw and edited footage.

- Editing page `#131211`.
- Header Inter Tight 300 tracking `.24em`, then Inter Tight 800 tracking `.15em`.
- Two `9:16` viewers.
- White source label and progress bar. Yellow `#f3d34a` program label and progress bar.
- Running timecode on each.
- Source carries voice and remains ungraded and uncropped.
- Program stage `1080x1920` displayed at scale `0.448`.
- Lower third deliberately empty for platform UI.

Six treatments:

1. Warm slats, arc words behind the head.
2. Black matte stage and white alpha silhouette.
3. Off-white `#f6f4ee`, black silhouette, brown ribbon passing behind and in front, serif-italic words.
4. Navy tracking view, white silhouette, tracking brackets and actual X/Y readout.
5. Dark amber relit room, real cutout, yellow mono word and brackets.
6. Curved upper words and stacked bold/serif captions inside a dotted safe-zone box.

FFmpeg creates `sil_white.webm` with `0xf4f6fb` and `sil_black.webm` with `0x0b0b0c`, `1080x1920`, `30 fps`, VP9 `yuva420p`, `-auto-alt-ref 0`, `-crf 24`, `-b:v 0`, `-g 15`.

Tracking samples alpha at `10 fps`, `bbox=min_val=128`. The face band is `crop=1080:260:0:in_h*0.36`. Face center is approximately band midpoint and head top `+570`. If `x2 > 990`, use `x1 + median head width / 2`. Smooth over `5 samples`. The cutout wrapper is scaled to `.85` from the bottom with side fades. Tracker remains stepped at `10 Hz`.

Program videos use `data-media-start` equal to `data-start`. Labels `21–26 px` must be at least `#a8a49b` for the stated contrast check.

Short whooshes on changes, click on tracker lock and bass impact on punch. “CLAUDE EDITED IT” is permitted only if factually true. Invented tracking metrics are prohibited.

## 2.23 `reel-yellow-cutaway`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-yellow-cutaway/SKILL.md` | Bare room shots, yellow graph-paper cutaways and giant neon punch words | Filmed speaker, transcript, optional genuine posters, thumbnails or screenshots | Finished reference clone, kept 2026-12-11 |

Automatic style `yellow`, implementation `kinoedits/scripts/styles/yellow.py`, reference `reference/Video-45580.mp4`, sample `Edited-video/ref-yellow.mp4`, template `hyperframes/v14-yellow`. The reference is `4:3` landscape. The sample is `1080x1920`, with `1440x1080` and `1920x1080` alternatives. **The room-shot treatment needs filmed footage.** The pale-yellow pages and word sequences can work independently with narration.

- Bricolage Grotesque 700/800, files `assets/fonts/bricolage-grotesque-latin-*.woff2`.
- Neon `#e8ff2a`.
- Page `#fdfcc8`, olive `#5d6a10`, `40 px` grid `rgba(140,150,40,.13)`.
- Dark card `#17171a`, radius `40`, magenta `#e11fd0`, hard shadow.
- Small room captions `2–3` words, `50 px`, `y ≈ 1680`.
- Side words `54 px`, left of head at eye level.
- Page words `190–210 px`, `y ≈ 560–660`.
- Giant words `226–330 px`, top `≈ 1350`, tracking `−0.05em`.
- Giant words must have top `≥ 1350`. The document reports that `1150` covered the chin.
- Each word replaces the last, hidden until its timestamp, scale `.84 → 1`, `back.out(2.2)`, `0.14 s`.
- Every room/page cut receives an orange-yellow light leak over `~0.28 s`, screen blend.
- Camera `1 → 1.04`, punch `1.1`.
- Short whoosh on leaks, card pop, bass impact on punch.

Without genuine visual assets it uses a drawn dark card with changing cells or a two-line statement. Numbers and labels come from the speech. Fake screenshots are prohibited.

## 2.24 `reel-cinematic-minimal`

| Path | Produces | Requires | State |
|---|---|---|---|
| `.claude/skills/reel-cinematic-minimal/SKILL.md` | Warm restrained talking head, thin white phrases, alternating crops and occasional paper cutaways | Filmed speaker, timed transcript, optional licensed b-roll, no cutout | Finished reference clone, kept 2026-12-11 |

Automatic style `minimal`, implementation `kinoedits/scripts/styles/minimal.py`, reference `reference/Video-79248.mp4`, sample `Edited-video/ref-minimal.mp4`, template `hyperframes/v15-minimal`. Reference length `61 s`, `4:3` landscape, adapted to `1080x1920`. It is also the long-form master's closest reference. **Its main visual language depends on filmed performance and grading.** Individual cutaway designs can carry narration independently.

- Warm, dark and soft footage.
- Vignette `radial-gradient(86% 62% at 50% 42%, transparent 46%, rgba(20,10,2,.6))`.
- Inter Tight 400 `58 px`, white lowercase, tracking `−0.035em`.
- Phrase fades with no word-by-word pop, highlight or box.
- Emphasis Inter Tight 300 `150–210 px`, tracking `−0.05em`.
- Alternate left/right with `64 px` inset, top `≈ 1396` on the vertical sample.
- Emphasis enters by opacity and `blur(14px)` to sharp over `0.26 s`.
- Suppress ordinary captions while emphasis is displayed.
- Hard cuts between normal and `~1.14x` crops at phrase boundaries, with gradual drift.
- Designed cutaways approximately every `8–10 s`.
- No flashes or bounces on room shots.

Cutaway designs:

- Green grid `#3fae77 → #125c39`, cream-framed live-footage polaroid, Caveat 700 handwriting, arrow drawn by clip-path wipe.
- Grey page `#d7d7da` with three torn green cards `#1f8a57`, `#2f9e68`, `#176b45`. One card rises for each real list point.
- Black title card with Anton `230 px` condensed caps and thin lowercase subtitle.
- Genuine b-roll with one large thin figure, example “₹20Lakhs”.

Torn edges use deterministic JS pseudo-noise. The polaroid's video must be outside the timed green page. `click-soft ≈ .4`, `whoosh-short ≈ .18`, pops for cards, one `impact-bass-1` on the black title.

---

## 2.25 Additional kit skill and reference inventory

These files supplement the 24 Claude skills. They are not additional Claude skill entries.

| Path | Contents | State |
|---|---|---|
| `kit/skills/semantic-match/SKILL.md` | Transcript-to-beat rule system for graphics, emphasis, icon, motion and sound selection | Finished interface specification. Actual rule table resides outside the requested files. |
| `kit/skills/longform-explainer/SKILL.md` | Automatic and manual JSON-driven long-form workflow | Finished procedural specification |
| `kit/skills/longform-explainer/references/plan-reference.md` | Plan schema, event limits, eight panel-row types, 21 icons and spelling rules | Finished reference with inconsistencies against the example |
| `kit/skills/longform-explainer/examples/plan.example.json` | Partial example of an AI-jobs video covering events through `92.6 s` | Example, no complete video plan, recap or ending |

### Visual-style transfer summary

| Style | Filmed subject in documented composition | Cutout | Narration-only reuse |
|---|---|---|---|
| Proof explainer | Yes | No | Diagrams, screenshots, proof footage |
| Explainer split | Yes | No | Full-screen diagram adaptation |
| Cinematic text-behind | Yes | Required | Type interlude only |
| 3D backdrop | Yes | Required | Entire 3D scene and UI can be separated |
| Editorial type | Small footage card | No | Typography can carry the story |
| Retro poster | Yes, except a pattern-only phrase | Required | Pattern and poster sequences |
| Paper collage | Intermittent | Optional | Full-screen collage is directly reusable |
| Data story | Normally bottom 45 % | Optional | Charts and counters are directly reusable |
| Neon marquee | Yes | Required | Marquee alone loses the documented occlusion effect |
| Lime billboard | Yes | Required | Large type alone loses the defining effect |
| Chrome layercut | Yes | Required | Interlude and HUD graphics |
| Wine glass | Yes | Required | Both interludes |
| Source/program | Yes | Required | Core before/after demonstration requires real source |
| Yellow cutaway | Yes | No | Yellow pages and kinetic words |
| Cinematic minimal | Yes | No | Paper and title cutaways |

Eight of the original 14 styles require a cutout. This corresponds to the count in `PLAN.md`.

---

# 3. Craft rules independent of a particular visual style

This section consolidates the general rules. The numerical variants specific to individual looks remain in Section 2.

## 3.1 Hooks and story selection

Sources: `skills.md`, `skills-longform.md`, `.claude/skills/hook-finder/SKILL.md`, `.claude/skills/hook-edit/SKILL.md`.

| Rule | Threshold or requirement |
|---|---|
| Reel thought | 8–12 s |
| Candidate extraction | 8–15 s, up to 30 s for a mini-story |
| Candidates returned | Best 3–6, strongest first |
| Picture inspection | 3–4 frames per candidate |
| Initial hook test | Does the first 2 s stop a scroll? |
| Hook editing window | First 3–6 s |
| Opening protected face interval | First 3 s |
| Start padding | 2–3 frames before the first word |
| First visual cut | 1.5–3.6 s, on the tension word |
| End padding | ~0.1 s after the final word |
| Long-form hook | 10–20 s |
| Long-form promise | Next 10–20 s |
| Additional reels from a long edit | 2–3 moments of 8–15 s |

Good candidates are a direct question, surprising or contrarian claim, concrete number, before/after, named example, one-line instruction or standalone thought.

Reject context-dependent lines, incomplete lists and stumbles or retakes that cannot be removed cleanly. Check eye contact, framing, blur and hand movement.

The hook finder scores hook strength, standalone meaning, payoff, delivery energy and picture quality. Its output contains rank, source in/out seconds, length, first words, reason and suggested style.

The hook-edit helper adds:

- Face and voice present immediately.
- No logo introduction, black frame or title before the speaker.
- One real, topic-specific image.
- No generic stock or illustration for that opening image.
- A short promise or tension statement.
- One soft pop on the first cut.
- Inspect frame `0`, `0.5`, `1.0`, the cut and cut `+ 0.2 s`.
- Remove visible site navigation, cookie banners and buttons from captured imagery.

## 3.2 Pacing and narrative continuity

Sources: `skills.md` §§2–5, `skills-longform.md` §§1–3, `kit/skills/semantic-match/SKILL.md`.

- Write a beat sheet before visual design.
- One idea per beat.
- Explain the current sentence visually.
- Put the largest emphasis on the sentence's meaningful word.
- Avoid unrelated decoration.
- Time picture changes to speech.
- Reel change interval `1–2 s`.
- Long-form change interval `15–30 s` in its main budget, `20–40 s` in its structure section.
- Long-form chapter interval `1–3 min`.
- No empty panel or dead frame over `~0.4 s`.
- Never interrupt speech merely to display a graphic.
- Do not remove meaningful speech for brevity.
- Preserve natural pauses in long-form.
- Use a visual contrast between problem and solution or question and answer.
- Keep the last meaningful picture resolved through the end.
- When semantic beats overlap, the later one wins.
- Calm sentences with no emphasized graphic may stay visually calm.

## 3.3 Captions and Roman Hinglish

Sources: `.claude/skills/hinglish-captions/SKILL.md`, `skills.md`, `skills-longform.md`, `kit/skills/longform-explainer/references/plan-reference.md`.

### Transcription and word accuracy

- Preserve the spoken wording.
- Do not translate.
- Do not correct spoken grammar.
- Retain rhythm-bearing fillers such as “na” and “zara”.
- Drop genuine stumbles.
- Spell English words in English.
- Write Hindi phonetically in Roman letters.
- Use one spelling consistently throughout.
- Double long vowels where appropriate, for example `khaali`, `baare`.
- No diacritics.
- Spellings should resemble ordinary WhatsApp typing.
- Verify every on-screen sentence against the transcript.
- Short descriptive labels may be summaries in the kit.
- Correct automatic transcript text without altering its timestamps.

### Exact spelling table

| Heard | Required spelling | Rejected variants |
|---|---|---|
| नहीं | `nahi` | `nahin`, `nhi` |
| है / हैं | `hai` / `hain` | `he`, `hein` |
| क्या | `kya` | `kyaa` |
| मैं / में | `main` / `mein` | `me` |
| हूँ | `hoon` | `hu`, `hun` |
| बहुत | `bahut` | `bohot` |
| क्योंकि | `kyunki` | `kyonki` |
| तो / भी / ही | `to` / `bhi` / `hi` | `toh` |
| करते / करना | `karte` / `karna` | `krte`, `krna` |

Other examples include `haathon se`, `dimaag`, `sawaal`, `pooch lena`, `question`, `AI`, `job`, `hire`, `software engineers`.

### Grouping and appearance

- `2–5` words per ordinary group.
- One line, with two lines allowed for stacked cinematic layouts.
- Break at pauses and natural sense boundaries.
- The helper accepts “question | ke baare mein” and rejects “ke | baare”.
- Group arrives `~0.04 s` before its first word.
- Group leaves immediately before the next group.
- Last group holds to the end.
- Only `2–4` key words per clip receive the strongest emphasis.
- Centered groups lay out all words initially.
- Upcoming words `≈ .25` opacity, then `1` over `0.16 s` with a small rise.
- Hidden-to-shown words are permitted in left-aligned layouts.
- Never animate letter-spacing or font-size.
- Emphasis uses a marker, accent-coloured italic word or scale.
- White or cream captions on footage receive a scrim or soft shadow.
- Minimum body `56 px`, small caps `34 px`, tags `28 px`.
- No eye or mouth coverage.
- Check word onsets against the mouth.
- Final line must be completely lit on the final frame.
- Long-form subtitles are delivered separately as `.srt`.

## 3.4 Proof, sources and factual integrity

Sources: `.claude/skills/proof-inserts/SKILL.md`, `.claude/skills/reel-proof-explainer/SKILL.md`, `.claude/skills/reel-data-story/SKILL.md`, `.claude/skills/reel-paper-collage/SKILL.md`.

1. Use genuine supplied or appropriately licensed material.
2. Prefer a primary source, such as an official product page, system card, paper or original post.
3. Check spoken numbers against that source and report discrepancies.
4. Never fabricate a headline, article, post, chat, review, chart, quote, screenshot, tracking metric or real-event photograph.
5. For an unsupported claim, the proof-explainer style permits captions alone. The older proof helper permits an illustration without a source label.
6. Quote exactly. Shorten by removing whole sentences without changing meaning.
7. Preserve outlet and date on an article card.
8. Blur private names, numbers and faces of non-public people.
9. Limit evidence excerpts to one headline and one or two highlighted lines, generally `2–5 s`.
10. Use one evidence insert at a time.
11. Introduce it on the claim word and remove it when the speaker moves on.
12. Highlight the actual matching sentence, with boundaries snapped to complete words.
13. Keep a visible source pill on official footage.
14. Mute source footage and preserve the speaker's voice.
15. Charts must use real, unrounded values and proportional geometry.
16. Show a chart source only when a source is actually named.
17. Do not invent a source label.
18. For collages, use creator assets first, licensed assets second, drawn SVG substitutes third.
19. Check the final frame of each insert for phone-size legibility, source visibility, correct highlight and private information.
20. List the evidence, sources, relevant links, licences and any unverified claims in delivery.

## 3.5 Sound design

Sources: `skills.md` §4, `skills-longform.md` §2.8, `.claude/skills/reel-sound-design/SKILL.md`.

### Library and offsets

The files are in `work/assets/sfx/`, copied into the project as `assets/sfx/`.

| Effect | Peak offset (s) | Typical volume | Purpose |
|---|---:|---:|---|
| `pop` | 0.12 | .30–.40 | Cards, bubbles, chips |
| `click` | 0.073 | .40–.60 | Toggles, ticks |
| `click-soft` | 0.073 | .40–.60 | Quiet emphasis |
| `whoosh` | 0.162 | .15–.30 | Beat changes and large entrances |
| `whoosh-short` | 0.162 | .15–.30 | Short transitions |
| `whoosh-cinematic` | 2.5 | .20–.30 | Long transition |
| `impact-bass-1` | 0.073 | .30–.40 | Punch word |
| `impact-bass-2` | 1.986 | .25–.35 | Swell, starting ~2 s early |
| `riser` | 3.472 | .15–.20 | Tension into reveal |
| `sparkle` | 0.027 | .20 | Payoff or success |
| `typing` | 0.454 onset | Up to 1.5 | Typing, trimmed or looped |
| `key-press` | Measure | Unspecified | Individual key |
| `chime`, `ping`, `notification` | Measure | Unspecified | Alerts |
| `error` | Measure | Unspecified | Wrong or denied action |
| `glitch-1…3` | Measure | Unspecified | Technical failure |

Unlisted offsets must be measured using HyperFrames `audio --json` or FFmpeg `astats`.

### Placement and mixing

- Each sound needs a visible cause.
- The desired transient is one frame after the picture, `≈ +0.033 s`.
- `data-start = hit_time − offset`.
- Alternatively trim with `data-media-start`.
- One `<audio class="clip">` per hit.
- Use `data-duration` to remove tails.
- The sound helper's example uses start `3.37`, duration `2.0`, volume `0.34`, fade-out `0.4`.
- At most one loud event per `0.5 s`.
- If two substantial events coincide, keep the more important sound.
- Never use the same effect three times consecutively.
- Alternate whoosh/short whoosh and pop/click.
- Use a swell or riser during setup, impact on the punch, then quiet.
- Low impact for the problem, bright sparkle for the solution.
- Never duck the voice for an effect.
- Automatic semantic mappings include question → soft click, number → pop, comparison → whoosh, verdict → click or sparkle.
- Voice processing is applied once.
- Reels `≈ −14 to −12 LUFS`.
- Long-form `−14 LUFS`.
- General sound helper peak `≤ −1 dBFS`.
- If peaks exceed that limit, reduce the effects.
- The three original approved reels measured `−11.7 LUFS / −1.0 dBFS`.
- Optional creator-supplied music is approximately `−28 LUFS` under speech, `−20` in gaps/interludes, with `0.3 s` fades.
- Align a musical beat with the punch when applicable.
- No unknown music sources.
- State measured loudness and effects used, and disclose the lack of listening verification.

## 3.6 Quality checks

Source: `.claude/skills/video-qa/SKILL.md` and both masters.

### Before rendering

- HyperFrames `Check passed`, `0 errors`.
- Snapshot `~0.1 s`, every beat, the frame immediately after every transition, the largest camera punch, last `0.25 s`, and all fast hand/head movement.
- Inspect every contact sheet.
- Fix missing media, overflow and unintended occlusion.
- Check text against the transcript.
- Check for blank panel regions.
- Inspect type at its largest punched-in camera scale.
- Check that counters and bars reach their final values.
- Confirm that frame-0 elements remain visible despite later tweens.

### Accepted warnings documented by the project

- Top safe-zone warnings on panels.
- `line_unread` on a final line ending with the clip.
- A contrast warning on one small red tag.
- Proof-explainer also accepts `line_unread` during fast speech.
- Generated long-form projects expect `studio_missing_editable_id`, `timeline_track_too_dense`, `nested_structure_needs_subcomposition`.

The kit requires shortening text when `text_below_floor` appears. `drawElement blank-frame suspect; re-capturing` is described as a renderer retry.

### Inspect the rendered MP4

| Test | Threshold |
|---|---|
| Reel sheet | `fps=2,scale=240:-1,tile=7x3` |
| Long-form sheet | `fps=1/10,scale=320:-1,tile=8x8` |
| Video | H.264, `yuv420p`, constant 30 fps |
| Audio | AAC 48 kHz |
| A/V duration | Within one frame |
| Text | No smaller than 28 px |
| Reduced-size inspection | Readable at 25 % size |
| Dead or empty frame | No longer than ~0.4 s |
| Boundary inspection | ±2 frames around each cut |
| Sync inspection | Start, middle and end |

Look for missing words, spelling inconsistency, covered eyes or mouth, accidental hiding behind the head, clipped edges, halos, specks, leftover backgrounds, cut-off limbs, one-frame pops, orange or grey skin and crushed blacks.

A repaired matte is checked against the actual backdrop as well as flat colours.

After changing an edit, rerun the relevant checks and inspect the changed moments again. Do not infer success from the previous render.

### Delivery honesty

The report names passed checks, remaining defects with timestamps and unverified properties. The explicit limitations are listening by ear, phone-screen colour and platform compression. A known defect prevents describing the edit as flawless.

---

# 4. Unfinished, unverified, deferred or known-wrong material

The quotations below are from the requested files. They describe the project's own status and recorded problems.

## 4.1 Root reel workflow

**`skills.md`**

> “Whisper's `--dtw` timestamps do not work in this build (returns −0.01).”

> “A phone-UI style was tried and rejected — do not rebuild it.”

> “The AI matte keeps background objects that touch the subject.”

> “No music bed yet — there is no licensed track in the project.”

> “You cannot hear. Say so, report the measured numbers, and ask the creator to judge balance.”

> “A passing check says nothing about how it looks.”

> “Busy background touching the hair (curtain rings) and a hand waving beside the face → matte cleanup is always needed for cutout styles.”

## 4.2 Long-form results and unresolved issues

**`skills-longform.md`**

> “Route A (transparent overlays laid on with FFmpeg) is still untested.”

The documented tested jobs, as of `2026-12-11`, are `Edited-video/longform-ai-job-2min.mp4` with `hyperframes/lf-aijob` and `Edited-video/longform-ai-job-full.mp4` with `hyperframes/lf-aijob-full`.

Creator feedback is quoted as:

> “the video is great but you did have so many cuts into that and also explanation needs to improve”

The interpretation of that feedback is explicitly qualified:

> “The creator sent a screenshot of the near-empty panel; that this is what "explanation" meant is the editor's reading of it.”

The recorded failures include:

> “The earlier `0.6 s / 0.15` setting gave 49 cuts in two minutes and was rejected by the creator.”

> “A paraphrase ("na karti") slipped in for "na karte" and cost a re-render — check every graphic against the transcript before rendering.”

> “It skipped 25 s of quiet speech in the cut and heard "nikaal diya hai" as "removed"/"left".”

> “`check` does not flag text that runs off the frame — only the snapshot shows it.”

Render-speed evidence is qualified:

> “The 7:16 result (13,092 frames, 1920x1080) rendered in roughly three minutes on this Mac (read off file timestamps, not timed exactly), so there is no need to render in sections at this length.”

The performance limitation is:

> “The engine logs "fast capture falls back to screenshot capture (filter:blur)" when any element is tweened with `filter: blur()`; it still finished, but for a much longer video prefer opacity/position-only entrances.”

Music remains unavailable in that workflow:

> “None is in the project today — deliver without it and say so.”

## 4.3 Proof insertion and sourcing

**`.claude/skills/proof-inserts/SKILL.md`**

> “Not automatic yet: the kino commands never invent proof.”

> “Add inserts by hand after the command, only with sources the creator gives, and say they are hand-added.”

> “New skill — the insert designs below have not been rendered or approved yet; show the first one to the creator before making many.”

This status belongs to the general proof-insert helper. The later proof-explainer document records a separately approved sample.

**`.claude/skills/reel-proof-explainer/SKILL.md`**

> “Why this works and the template-only explainer was called "worst": the creator's references are edited by a human editor with real proof on screen.”

> “use `-l en` for English talks — `-l hi` hallucinated "बाल बाल…" over 30 s of English”

> “Capture text/paragraph screenshots in the in-app browser (headless Chrome is often blocked — openai.com returned an empty shell)”

> “Split each row into words by column gaps ≥ 7 px; snap highlight start/end to word edges (`words_in_row()` in the build script) — free fractions cut words in half ("ma|x", "inc|luding").”

> “You cannot hear: report numbers, ask the creator to judge.”

## 4.4 Cutout failures

**`.claude/skills/subject-cutout/SKILL.md`**

> “The AI matte on this creator's footage always needs repair: the background is busy (curtain rings touching the hair) and a hand waves beside the face.”

> “A luma gate on the keep-mask punched holes in the hand; avoid it.”

> “Plain `-loop 1` with `-shortest` never terminates in a complex graph (it wrote 770 MB before being stopped).”

> “PNG → gray arrives as 16–235; stretch it: `lut=y='clip((val-16)*255/219,0,255)'`, or masks leave an 8 % ghost.”

> “`lut` has no `clipval()` — use `clip(x,0,255)`.”

> “`maskedmerge` has no `shortest` option; bound the stream with `-frames:v N`.”

The document also anticipates residual defects:

> “Tell the creator about anything still visible (small ring nub, flattened hair corner) rather than hiding it.”

## 4.5 Caption, rendering, audio and review limitations

**`.claude/skills/hinglish-captions/SKILL.md`**

> “With auto-detect this model translated the speech to English and repeated lines.”

> “`--dtw` word timestamps do not work in this whisper build (every token returns −0.01).”

**`.claude/skills/reel-sound-design/SKILL.md`**

> “There is no licensed music in this project.”

> “You cannot hear. Work from measurements and rules, say so in the delivery, and ask the creator to judge the balance by ear.”

**`.claude/skills/video-qa/SKILL.md`**

> “What could not be verified: sound by ear, colour on a phone screen, platform compression.”

> “Never describe an edit as finished or flawless if a known flaw remains — name it.”

**`.claude/skills/reel-data-story/SKILL.md`**

> “Snapshot the final frame of each counter (a counter stopped mid-way is the classic seek bug).”

**`.claude/skills/reel-yellow-cutaway/SKILL.md`**

> “Giant words must sit below the mouth on this creator's tight framing (top ≥ 1350) — at 1150 they covered the chin.”

**`.claude/skills/reel-wine-glass/SKILL.md`**

> “Note: the creator rejected a phone-mockup UI style.”

**`.claude/skills/reel-source-program/SKILL.md`**

> “Small mono labels (21–26 px) fail the contrast check below `#a8a49b` on this panel colour.”

## 4.6 Kit limitations

**`kit/skills/longform-explainer/SKILL.md`**

> “If there is a `PROBLEMS` list, those stretches have no word times — put nothing word-timed there.”

> “If you cannot view images, tell the user the frames were not inspected.”

> “Report in the user's language: where the file is, its length, how many seconds were cut, the chapter times (ready for a YouTube description), and plainly what you could not verify — you measured the loudness but did not listen, there is no music, and any facts or names in the graphics come from the speaker and were not fact-checked.”

> “Stop: this skill is for landscape; use a reel skill”

The last quotation is the troubleshooting response for vertical video.

**`kit/skills/semantic-match/SKILL.md`**

> “If the file is missing, play nothing”

The semantic-match document does not include a fallback sound-selection algorithm or the actual concept database.

## 4.7 Product and model work

**`PLAN.md`, dated 12 Dec 2026**

The document claims the following are done and tested:

- Engine with `14` reel styles and long-form.
- `/studio` upload/drop, cut, Whisper, edit, preview and MP4 export.
- Browser-saved projects.
- Studio-to-editor and editor-to-studio-to-editor hand-offs.
- OpenCut-based `/editor`.
- AI director `LFM2.5-350M` using WebGPU.
- Free site, no login, no kit download, analytics at `/api/e` and `/admin`, coffee links.

The untrained model's limitation is documented:

> “AI director (LFM2.5-350M, WebGPU) wired in with validated hints; untrained it picks keywords but not sentence kinds.”

Training pipeline claims:

- `q4f16`, `255 MB`, Liquid's layout, compatible with transformers.js.
- Byte-identical round trip.
- Shardable below `25 MB`.
- Scripts in `work/director/`.
- `142 real + 600 synthetic` labelled sentences.
- Validator `742/742`.

The training status remains marked:

> “A3 (RUNNING): real LoRA fine-tune on A2 data, held-out test — kind accuracy + keyword validity, base vs tuned, measured on the q4f16 file.”

Later in the same section:

> “A4 DONE. Model served same-origin at /models/director-v1 (246 MB, 13 onnx files <25 MiB); director.worker.ts points to it, few-shot dropped; verified in browser (hints: 15→number, investments→verdict-yes, privileged→emphasis). HF hosting optional later.”

> “DONE: tuned kind acc 74% (vs 34%), runs in the studio.”

Browser transcription limitations:

> “Only large-v3-turbo ("Best", 566 MB on GPU) gives usable Hinglish (~89%); base/small fail.”

> “Best is now the default; Fast (139 MB) is the English-only fallback on machines without WebGPU.”

> “RESOLVED: no lighter LOCAL Hinglish model exists (566 MB turbo is the floor; small/medium 46–62%, unusable).”

> “Kept repetition_penalty 1.1 in whisper.worker.ts (helps English fallbacks, no regression).”

> “DECISION (creator, 12 Dec): LOCAL ONLY — no cloud fallback.”

These accuracy and model-availability claims are local project claims. The requested files contain no independent benchmark results or evaluation dataset.

Under the heading **“C. Later (not started)”**:

> “Speaker cutout in the browser → unlocks the 8 cutout styles in the studio.”

> “Editor icons/share image → kinoedits art.”

> “Deploy checklist: D1 create, `ADMIN_TOKEN`, headers check (cross-origin isolation for the studio).”

> “Engine is minified at build (not a real lock; see memory).”

Under open questions:

> “Trained model host: the creator's Hugging Face account, public repo (agreed 12 Dec). Upload needs their login when the model is ready.”

The Buy Me a Coffee question is marked answered, using `buymeacoffee.com/pranvv` in `site/src/config.ts`.

## 4.8 Editor-first generation, assets and memes

**`EDITOR-PLAN.md`, dated 12 Dec 2026**

Current arrangement:

> “Today there are two surfaces (studio + editor) with a hand-off.”

The document first recommends reusing the existing Studio engine through an embedded workflow, then records this decision:

> “Decision (12 Dec): A — in-editor engine.”

> “The editor bundles the browser engine; generation happens inside the editor, no jump to the studio.”

> “Reuse the studio's browser modules (vendored copy + a refresh script), not a rewrite.”

The proposed implementation names Pyodide, Whisper, the director, Next.js, OpenCut and MiniLM.

Proposed AI responsibilities are salience, ambiguous meaning, asset matching, search-query generation and pacing judgement. Rules retain responsibility for layout and rendering.

The asset workflow is still phrased as an extension:

> “OpenCut's media panel already imports files; extend it so these assets are: (a) usable on the timeline, (b) offered to the AI as a pool to place automatically (see below).”

The proposed pool includes video, photographs, memes, GIFs, logos and music.

Licensing and provider statements:

> “Tenor API is dead; Giphy is paid/attribution for commercial.”

> “Optional GIF search behind an off-by-default toggle, using a provider the creator signs up for (Giphy paid, or Klipy — terms unverified).”

The proposal prioritizes user assets, then a small CC0/self-made starter pack, with optional external search disabled by default.

The matching workflow is a director-generated query or mood, MiniLM embeddings of the query and asset filenames/tags, and selection above an unspecified threshold. Reel placement is full-screen or a corner sticker. Long-form placement is side, lower-third or b-roll. Duration `~1.5–2.5 s`, synchronized to a word and accompanied by an existing sound cue. Both `9:16` and `16:9` are intended.

Listed phases remain:

> “Assets + meme panel in the editor”

> “Editor-first generate (option B)”

> “AI meme/asset auto-placement: director query per line → MiniLM match against the user's asset pool + starter pack → placed on the timeline as editable overlays.”

> “Needs the trained model (workstream A) to be good first.”

No completed meme-placement test, matching threshold, shipped pack or verified GIF integration is documented.

## 4.9 Research-stage uncertainties

**`platform-research.md`, dated 11 Dec 2026**

Pricing and currency:

> “Prices third-party pages se liye hain jahan official page nahi mila — launch se pehle official pricing page par confirm karna.”

> “USD→INR ≈ ₹88 maana hai (assumption).”

Manual editing and automation:

> “abhi har video ke graphics ek AI agent ne haath se likhe, frames dekhe, galtiyan theek ki (text frame se bahar, galat shabd, khaali panel).”

> “Automation abhi proven nahi.”

> “Is project ke edits agent + review se bane.”

> “Template engine banake dekhna hoga ki bina haath lagaye kitne % videos theek nikalte hain.”

Transcription:

> “Hinglish transcription galti karta hai — is video mein Whisper ne 25 second skip kiye aur ek line galat suni.”

Creative rejection:

> “Style ki pasand subjective hai — isi session mein ek style ("phone UI") aur ek mix reject hua.”

Market uncertainty:

> “Market size ke andaze $1.2B se $15B tak hain — itna farak hai ki kisi ek number par bharosa mat karo.”

Implementation estimate:

> “Akele banana — editor UI + queue + payments + support ek insaan ke liye 2–4 mahine ka kaam hai (andaza).”

The pricing section is explicitly titled:

> “Price ka shuruaati hypothesis (test karna hai, fix nahi)”

The proposed validation stages are `5–10` creators in weeks `0–2`, two JSON template styles tested on `20` videos in weeks `2–6`, a simple web app in weeks `6–10`, then remaining styles, brand kits and automatic reels.

The free-tier assumptions are qualified:

> “Gemini free quota ke reports 20 se 1,500 requests/day tak hain — AI Studio mein dekhna; free tier ka data product improve karne mein use ho sakta hai”

> “Free tiers ka bharosa — Oracle ne free tier aadha kiya, Gemini ne quota kaata. Beta ke liye theek, business ke liye nahi.”

These are dated research proposals. The following day's `PLAN.md` records a different product and deployment direction.

---

# 5. Platform research

Source: `platform-research.md`, dated **11 Dec 2026**.

## 5.1 YouTube Shorts and Instagram Reels

The requested platform-specific information is absent from this file.

| Requested claim | YouTube Shorts | Instagram Reels |
|---|---|---|
| Minimum video length | No claim | No claim |
| Maximum video length | No claim | No claim |
| Recommended length | No claim | No claim |
| Supported aspect ratios | No claim | No claim |
| Resolution requirement | No claim | No claim |
| Top safe area | No claim | No claim |
| Bottom safe area | No claim | No claim |
| Left/right safe margins | No claim | No claim |
| UI obstruction dimensions | No claim | No claim |
| Caption-safe rectangle | No claim | No claim |
| Watch-time or retention threshold | No claim | No claim |
| Replay or completion signals | No claim | No claim |
| Shares, saves or engagement ranking | No claim | No claim |
| Recommendation eligibility | No claim | No claim |
| Reach advantages or penalties | No claim | No claim |
| Official platform source | None | None |

The file does not contain a YouTube Shorts research section. It does not mention Instagram.

It contains generic references to “shorts”, reels, YouTube editing products and long-form production. There are no official YouTube Help, YouTube Creator, Instagram Help, Meta or Instagram ranking-source links.

## 5.2 What the file actually claims about short and long videos

All claims in this table belong to the document dated `11 Dec 2026`. The external links are the document's own listed sources. I have not independently checked those links.

| Claim | File location | Source status |
|---|---|---|
| A 30-second reel costs approximately ₹1–3 in cloud computation | §§1, 2.1 | Project estimate using component prices. No direct source for the total. |
| A 10-minute video costs approximately ₹5–20 in cloud computation | §§1, 2.1 | Same estimate methodology. |
| Device processing could cost approximately ₹0.3–1 | §1 | Unsourced combined estimate. |
| OpusClip converts long videos into shorts | §4 | Lists [eesel](https://eesel.ai/blog/opusclip-pricing), [Castmagic](https://www.castmagic.io/blog/opus-clip-pricing), [BrandBoostLeo](https://brandboostleo.com/blog/opus-clip-problems) and [Trustpilot](https://ie.trustpilot.com/review/opus.pro). |
| OpusClip free 60 credits, $15 for 150, $29 for 300, one credit per source minute | §4 | Same listed sources. No individual claim-to-source mapping. |
| Credits expire after 60 days and projects become unavailable 3 days after cancellation | §4 | Same third-party and user-review source group. |
| Submagic $19 for 15 videos up to ~2 min, $39 for 40 up to 3–5 min, $69 for 100 per month | §4 | [Submagic pricing](https://submagic.co/pricing). These are editing-product limits. |
| Submagic lacks a Hinglish setting and Roman captions require manual retyping | §4 | [Submagic Hindi subtitles page](https://submagic.co/auto-subtitle-generator/hindi). |
| Gling provides YouTube talking-head rough cuts | §4 | [Gling pricing](https://gling.ai/pricing). |
| Indian human editing costs ≈ ₹500–3,000 per reel, ₹1,500–15,000 per YouTube video | §4 | Lists [Fueler editing rates](https://fueler.io/blog/freelance-video-editing-rates-india-vs-global-market). |
| Human editing turnaround 1–3 days | §4 | No individually mapped source. |
| New tools mainly serve shorts or faceless videos and have weaker long talking-head explanations | §4 | Lists [OverseerOS](https://www.overseeros.com/blog/best-ai-video-editors-for-youtube) and [Odysser](https://www.odysser.com/blog/best-ai-video-editors-youtube). Comparative conclusion has no direct benchmark. |
| Competitors have “Shorts-only, 2–5 min limit” | §5 | Generalized competitive claim. No named source on that row. |
| Proposed kinoedits long-form explainer duration 7–20 min | §5 | Internal product proposal. |
| ₹49 per reel, ten for ₹399 | §7 | Explicit pricing hypothesis. |
| ₹249 for a long video up to 15 min | §7 | Explicit pricing hypothesis. |
| ₹499 monthly for 15 reels and 2 long videos | §7 | Explicit pricing hypothesis. |

**The `30-second reel` is a costing example.** The `2–5 min` figures concern competing editing services. The `7–20 min` and `15 min` figures refer to proposed kinoedits products. None establishes a Shorts or Reels platform limit.

## 5.3 Research cost assumptions

For completeness, these are the components behind the video-cost claims.

| Component | Assumption in the document | 10-minute video | 30-second reel |
|---|---|---:|---:|
| Transcription | Groq Whisper large-v3-turbo, $0.04/audio-hour | ≈ ₹0.6 | ≈ ₹0.05 |
| Alternative transcription | Sarvam ₹30/hour | ₹5 | — |
| AI edit plan | ~14k input, ~4k output tokens | ≈ ₹0.3–6 | ≈ ₹0.1–1 |
| Rendering | 8 vCPU, $0.22–0.25/hour | ≈ ₹5–13 | ≈ ₹0.5–1 |
| Cutout | GPU matting | — | ≈ ₹0.5–1 |
| Storage | R2 $0.015/GB-month, free egress, 10 GB free | ≈ ₹0.3 for 1 GB, 7 days | ≈ ₹0.02 |
| Payment | Razorpay 2% + GST = 2.36% | 2.36% of price | Same fee model |
| Failure allowance | 1.5× buffer | — | — |

Relevant sources listed by the file include [Groq](https://groq.com/pricing), [Sarvam](https://docs.sarvam.ai/api-reference-docs/getting-started/pricing), [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/), [Remotion Lambda](https://remotion.dev/docs/lambda/cost-example), [Hetzner CCX33 through Spendark](https://spendark.com/instances/ccx33/) and [Razorpay](https://razorpay.com/pricing).

The cloud rendering estimate assumes a cloud CPU is `3–6×` slower than the project's M5 Pro Mac. That multiplier is presented as an assumption.

The document also assumes a `10-min 4K` phone upload can be `3–4 GB`, against `5–10 MB` for extracted audio. These are unsourced operating estimates.

## 5.4 Reach and safe-area statements located elsewhere

These are internal editing rules or observations. `platform-research.md` does not substantiate them.

| Document | Actual statement or requirement | Evidence status |
|---|---|---|
| `.claude/skills/hook-finder/SKILL.md` | Whether the first 2 s stop a scroll | Editorial scoring criterion |
| `skills.md` | Picture change every 1–2 s | Internal storytelling rule |
| `skills.md` | Standard safe line would cover the mouth | Observation about this creator's framing |
| `.claude/skills/hinglish-captions/SKILL.md` | Chest captions `y ≈ 1370–1510` | Creator-specific positioning |
| `.claude/skills/reel-source-program/SKILL.md` | Lower third stays empty for platform UI | Style-specific assertion, no external source |
| `.claude/skills/reel-yellow-cutaway/SKILL.md` | Captions at `y ≈ 1680` described as lifted out of platform UI | Style-specific assertion, no external source |
| `.claude/skills/video-qa/SKILL.md` | Platform compression cannot be verified | Explicit limitation |

There is no evidence in the requested documents connecting those choices to a measured increase in YouTube Shorts or Instagram Reels reach.

---

# 6. Contradictions between documents and skills

The differences below include direct conflicts, later exceptions to earlier rules, and status discrepancies that Studio cannot resolve from the documents alone.

## 6.1 Style count, approval and status

| Issue | Statements in the documents |
|---|---|
| **14 versus 15 styles** | `skills.md` description and fast path say 14. `PLAN.md` says 14. The master index and actual files contain 15 visual styles after adding `reel-proof-explainer`. |
| **Hook finder omits the preferred proof style** | `skills.md` says proof-explainer should be used first for news, launch and tech explainers. `hook-finder/SKILL.md` offers the previous 14 only. |
| **Automatic coverage** | `skills.md` describes automatic style selection and `kino styles` for 14 styles. Proof-explainer documents `work/take2-ref/build.py` and has no corresponding automatic style ID. |
| **Three approved versus four approved** | `skills.md` §3 still calls its three recipes “The three approved styles”. The earlier index also records proof-explainer approval on 2026-12-13. |
| **Proof approval** | `proof-inserts/SKILL.md` says its designs have never been rendered or approved. `reel-proof-explainer/SKILL.md` records a 98 s approved proof-based sample. These refer to overlapping techniques with different documented approval status. |
| **Style numbering** | Paper collage is labeled style 6 and uses `v7-collage`. Data story is style 8. The rejected phone-UI style is absent, leaving inconsistent numbering. |

## 6.2 Automation, implementation and product architecture

| Issue | Statements in the documents |
|---|---|
| **Automation maturity** | `platform-research.md` on 11 Dec says automation is unproven and graphics were written by hand. `PLAN.md` on 12 Dec declares the 14-style automatic engine done and tested. The skill fast paths also claim deterministic automatic output. |
| **Determinism and manual intervention** | The automatic skill files promise identical output across AI models. They also prescribe model-dependent proofreading, visual inspection and optional hand-editing, explicitly acknowledging that hand-tuned output loses that equivalence. |
| **HTML authoring** | `skills.md` describes hand-authoring HyperFrames HTML. The kit long-form skill says “You never write HTML, CSS or FFmpeg commands yourself.” The latter permits only JSON changes. |
| **Script paths** | The kit long-form skill uses `kit/scripts/...`. `semantic-match` and the reel recipes use `kinoedits/scripts/...`. The original long-form master uses `tools/jumpcut.py`. No requested file defines how those roots correspond. |
| **Project directory** | Long-form master specifies `hyperframes/<project>-gfx/`; the kit builds `hyperframes/NAME`. The documented completed examples use `hyperframes/lf-aijob` and `hyperframes/lf-aijob-full`. |
| **Local-only versus cloud** | The 11 Dec research recommends hybrid cloud export, audio-first upload and paid rendering. `PLAN.md` on 12 Dec specifies a free, local browser product with no upload, no login, no pricing and no cloud fallback. |
| **Engine availability** | `PLAN.md` declares the engine done for 14 styles, while browser cutout remains “Later (not started)”. The same plan says eight styles depend on that capability. Local engine availability and browser availability therefore differ. |
| **Editor architecture** | `EDITOR-PLAN.md` recommends option B, records a decision for option A, then lists phase 2 as option B. The phase list has not been reconciled with the decision. |
| **Editor technology** | The original `skills.md` protects an existing `editor/` Remotion project and uses HyperFrames. `PLAN.md` describes `/editor` as an OpenCut fork. `EDITOR-PLAN.md` names `opencut-editor` and an in-editor Pyodide engine. The documents do not establish one authoritative build layout. |
| **Director training status** | `PLAN.md` says A3 is RUNNING, A4 is DONE, and reports tuned accuracy 74% versus 34%. The running marker remains alongside the completed result. |
| **Model hosting** | `PLAN.md` describes tested same-origin hosting, says HF hosting is optional later, and still lists the creator's public Hugging Face repository as an open upload dependency. |
| **Model size** | `PLAN.md` gives `255 MB` for the q4f16 pipeline and `246 MB` for the served model. Packaging differences may explain this, but the documents do not reconcile the figures. |

## 6.3 Clip duration, hooks and pacing

| Issue | Statements in the documents |
|---|---|
| **Reel length** | `skills.md` defines a hook as `8–12 s`. Hook finder allows `8–15 s` and mini-stories up to `30 s`. The automatic example uses `--length 35`. Proof-explainer covers `45 s–3 min`. |
| **Long-form length** | Root and Claude long-form skills say `3–20 min`. Kit says `1–20 minutes`. Research proposes `7–20 min`, with a paid example capped at `15 min`. |
| **Opening universal rule** | `hook-edit` applies its real-image top-panel hook to every reel or explainer. Many styles specify different first frames, including the 3D backdrop, marquee, data stage and plain room shot. |
| **Full-bleed opening** | `hook-edit` forbids full-bleed coverage in the first `3 s`. Its own `Video-22820` observation reports a full-bleed GPU cut at `1.4 s`. |
| **First-frame design** | `skills.md` prohibits bare footage at `t = 0`. `hook-edit` records a reference opening with `0.5 s` face-only. Yellow-cutaway and cinematic-minimal prescribe nearly bare room shots. |
| **Opening sound** | `hook-edit` calls for one soft pop and no impact. The explainer-split recipe uses a riser under the hook and bass impact on its punch word. |
| **Reel change frequency** | Master and QA specify `1–2 s`. Proof-explainer specifies `1.5–3 s`. Cinematic-minimal uses designed cutaways approximately every `8–10 s`, with smaller changes between them. |
| **Long-form change interval** | `skills-longform.md` §1 says `15–30 s`. Its §3 says `20–40 s`. QA uses `15–30 s`. The kit warns on gaps over `25 s`. |
| **One diagram per sentence** | Explainer-split creates one diagram per sentence. Proof-explainer specifically rejects a new layout per sentence and evolves one diagram per idea. |
| **Previous graphic must leave** | `skills.md` requires the old graphic to leave first. Data-story retains a previous chart at scale `.3`, opacity `.6`. Proof-explainer evolves the same diagram, and long-form panels keep all components present. |
| **One look per reel** | The master prohibits mixing looks inside a 10-second clip. Several named styles intentionally contain radically different full-screen interludes. These are defined as parts of those styles, creating an exception to the general visual rule. |

## 6.4 Captions and safe areas

| Issue | Statements in the documents |
|---|---|
| **Upcoming words must never be hidden** | `skills.md` says opacity `≈ .25`, never hidden. Editorial type hides left-aligned words, billboard hides centered lead-ins, yellow cutaway hides entire individual words, and cinematic-minimal fades phrases. |
| **Opacity variants** | Shared `≈ .25`, split `.26`, cinematic `.34`, 3D `.24`, marquee `.3`, proof `.45`. |
| **Caption group length** | Standard `2–5 words`, proof `1–3` and `≤ 20 chars`, marquee `1–3`, yellow `2–3`, paper `2–4`, cinematic-minimal one phrase. |
| **Word-by-word requirement** | Master specifies word-by-word captions. Cinematic-minimal expressly prohibits word-by-word pop. Editorial and paper use the primary graphics as captions. |
| **56 px body minimum** | Billboard uses `50 px` lower captions, yellow uses `50 px`, paper speaker strips `44 px`, retro `34–38 px`. |
| **28 px absolute minimum** | QA says no text below `28 px`. Proof-explainer uses `22 px` labels and `26 px` node labels. Source/program uses `21–26 px`. Data-story allows source tags `26–28 px`. |
| **Safe positioning** | Caption helper suggests `y ≈ 1370–1510`. Proof captions are at `y 1520` and move `150 px`. Yellow uses `y ≈ 1680`, retro `y ≈ 1700`. Source/program leaves the lower third empty. |
| **Every spoken word** | QA requires every spoken word. Data-story and wine-glass omit a number or punch word from captions while it is displayed elsewhere. Editorial and paper eliminate the separate track. The compatible interpretation is complete on-screen coverage, but the documents do not state a universal test for that interpretation. |
| **Proof hook wording and exact speech** | Caption and long-form rules require exact spoken wording. Hook-edit calls for a condensed `3–6` word promise or tension statement. The kit separately allows summary labels. |
| **Single accent** | Shared three-style master specifies one accent colour. Split uses lime and red, the 3D scene changes between lime and red, and editorial uses coral and yellow. |
| **Top safe-zone warnings** | The general QA process treats safety and occlusion checks seriously, while explicitly accepting top safe-zone warnings on approved panel layouts. No numerical platform rectangle resolves this. |

## 6.5 Long-form operational conflicts

| Issue | Statements in the documents |
|---|---|
| **When to transcribe** | Original long-form master transcribes the raw recording, plans cuts, then transcribes the result. The manual kit cuts first and transcribes only the cut. |
| **Silence threshold** | Original master defaults to `1.0 s` and gives an absolute floor of `0.8 s`. Kit says never lower `1.0`. |
| **Vertical input** | Original master asks whether to create vertical long-form or 16:9. The kit says stop and use a reel skill. |
| **Opening length** | Original long-form cold open `10–20 s`. Kit opening `say` is `5–10 s`. The original section also permits full reel treatment. |
| **Chapter duration** | Original budget says `1.5–2 s`. Its recipe adds `0.4 s + ≈ 3 s + 0.3 s`, approximately `3.7 s`. Kit fixes chapters at `3.8 s`. |
| **Explanation requirement** | Original master suggests an explanation panel for material over `~15 s`, usually `20–60 s`. Kit requires panels for `12 s or more`, with a hard minimum of `12 s`. |
| **Fact-card duration** | Original master `5–20 s`. Kit guide `5–15 s`. Kit reference hard minimum `4 s`. |
| **Kit card example** | The reference card runs `111.6–129.2`, or `17.6 s`, beyond the kit's typical `5–15 s` range, though still above the minimum. |
| **Recap count** | Long-form recipe `4–5`, structure `3–5`, kit `2–5`. |
| **Recap placement** | Original master places recap after the last word. Kit guide describes the last `5 s`. Kit reference says it is added after video end and has no `at`. |
| **Panel size** | Original long-form master gives approximately `890 px` width. Kit error examples describe `950 px` available for row height. These are different dimensions and should not be combined into a single inferred panel specification. |
| **Plan schema completeness** | Kit guide says lower thirds use the panel side, but `plan-reference.md` lists no `lower-third` event schema. |
| **Plan accent rule** | `plan-reference.md` permits at most one accent line per `say`. `plan.example.json` has two accent lines in its first block. |
| **Plan overlap example** | The example chapter begins at `44.2`, lasts `3.8 s` through `48.0`, and a `say` begins at `46.0`. The example assigns opposite sides, so that overlap is allowed by its side rule. The general sentence “End one before the next starts” is broader than the example. |
| **SRT delivery** | Root long-form master and Claude skill require a separate `.srt`. The kit's nine-step delivery process names the MP4 and review sheet, with no explicit SRT generation or delivery step. |
| **Language of delivery** | Root masters and QA specify Hinglish. The kit says the user's language. |
| **Recommended route** | Long-form master calls Route A suitable for most of a long video while simultaneously declaring it untested. Both recorded jobs use Route B. |

## 6.6 Source handling and factual verification

| Issue | Statements in the documents |
|---|---|
| **Who supplies proof** | The proof-inserts opening says only creator-given sources. Its honesty rules also allow licensed material fetched through `/media-use`. Proof-explainer requires finding primary sources through web search and obtaining official footage. |
| **Unsupported claim** | Proof-inserts suggests drawn icons without a source label. Proof-explainer says captions only. |
| **Fact-checking** | Kit long-form delivery explicitly says facts and names were not fact-checked. Proof-explainer requires verifying numbers and reporting mismatches. |
| **Highlight sound** | Proof-inserts specifies no sound during the highlight wipe. Proof-explainer specifies a soft click at `.22` on each highlight. |
| **Highlight timing** | General proof-inserts says `0.3 s` on the spoken word. Proof-explainer uses `0.45 s` starting `0.05 s` before the word. |
| **Source tags** | Data-story displays a source only if the creator supplied one. Proof-explainer requires active source discovery for claims. |
| **Images** | Paper collage allows licensed generated imagery while prohibiting fake real persons or events. Hook-edit requires real imagery and excludes illustration. These are different sourcing restrictions for different visual roles. |

## 6.7 Sound and loudness

| Issue | Statements in the documents |
|---|---|
| **Music availability** | Root reel and long-form masters plus sound-design say no licensed music exists. Proof-explainer specifies a synthesized licence-free original bed from `work/music/make_bed.py`. |
| **Reel loudness** | Master and sound helper specify `≈ −14 to −12 LUFS`. Automatic sound description says `−14 LUFS`. The three approved samples measured `−11.7 LUFS`. |
| **True peak** | General QA and sound helper `≤ −1 dBFS`. Long-form master `≤ −1.5 dBFS`. Proof-explainer `≤ −1.2 dBFS`. |
| **Recorded long-form peak** | Long-form job 2 measured `−1.4 dBFS` before graphics against its own `≤ −1.5 dBFS` target. |
| **Voice normalization** | General voice chain uses `I=-15`. Original long-form uses `I=-14`. These are different intermediate voice-chain targets. |
| **Effect start versus peak** | Semantic-match specifies starting the sound file directly at `sound_t`. Sound-design requires subtracting the measured offset and placing the transient one frame after the picture. The semantic file does not establish whether `sound_t` is already compensated. |
| **Punch sound** | Shared storytelling and sound rules call for type, camera punch and impact together. Proof-explainer explicitly bans impacts and risers. Editorial bans impacts and camera punches. Paper collage bans bass impacts. |
| **Effect repetition** | Sound helper prohibits three identical consecutive effects. Some style recipes assign the same effect to every card, word or transition without specifying an alternation mechanism. |

## 6.8 Technical implementation conflicts

| Issue | Statements in the documents |
|---|---|
| **Whisper language** | Root masters and caption helper say always `-l hi -mc 0`. Proof-explainer requires `-l en` for English and records hallucinations from Hindi mode. Long-form recovery instructions run both languages. |
| **Word timing method** | Original reel workflow uses manually placed RMS onsets because `--dtw` returns `−0.01`. Long-form and proof workflows use `-ml 1 -sow`. These are separate mechanisms, with no single documented fallback order across all workflows. |
| **Continuous versus segmented cutouts** | Root contract expects cutout and base to start at `0`. Source/program uses a separate video for each treatment with `data-media-start` equal to its later `data-start`. |
| **Allowed animation properties** | Reel contract permits transforms, opacity, filter and clip-path. Long-form contract describes transforms/opacity only. Several styles require blur or clip-path animations. |
| **Network use** | HyperFrames composition rules forbid network fetches while permitting CDN ES imports. Proof-explainer separately requires web search and source capture before composition. The documents imply a distinction between asset preparation and rendering, without a combined network policy. |
| **Universal camera punches** | The three-style master requires `1.05–1.13` on every key word. Data-story uses only `1.06` on the headline number, retro uses wobble, editorial uses none, minimal uses a `~1.14x` crop. |
| **Landscape handling** | Automatic reel pipeline frames landscape into `9:16`. The manual FFmpeg recipe directly scales to `1080:1920` without documenting the face crop. Yellow-cutaway allows keeping landscape at `1440x1080` or `1920x1080`. |
| **Full-clip contact-sheet coverage** | The manual reel command samples `2 fps` into one `7x3` sheet with `-frames:v 1`. That contains 21 sampled frames, covering approximately `10.5 s`. It cannot show the entire longer reel, despite instructions to tile the whole clip. The long-form `8x8` sheet at one sample per `10 s` similarly covers about `640 s`, shorter than the maximum 20-minute input. |
| **Automated layout guarantees** | Kit long-form says its scripts cannot create off-screen text or half-empty panels. The same skill includes explicit recovery procedures for text overflow, empty panels, excessive row height and text over the speaker. |

---

**Inventory boundary.** The requested files contain specifications and reported results, but do not include the actual style Python implementations, the 44-family concept table, the trained model evaluation results, the referenced HyperFrames projects, licences themselves, source footage or rendered sample videos. Consequently, the documented techniques, approval dates and measured examples can be inventoried, while actual implementation completeness, rendering fidelity and platform performance remain unverified.