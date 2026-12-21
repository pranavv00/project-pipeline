# kinoedits — code inventory for Studio

Read-only inspection of the working directory. No project commands, builds, installations, renders or tests were run. I inspected the source, parsed the test fixtures and font metadata, compared duplicated files, and probed six existing videos.

Paths below are relative to the working directory. Within sections about the engine, `scripts/` means `kit/scripts/`. Line counts use `wc -l` unless otherwise noted.

## 1. Architecture of the engine in `kit/`

The engine is a Python command-line application which orchestrates FFmpeg, whisper.cpp and HyperFrames. Python decides the edits and generates HTML, CSS, SVG and JavaScript. HyperFrames renders that generated project. The separate Remotion project has no role in this pipeline.

There are two processing paths.

```text
LONG FORM
Source video
  → jumpcut.py
  → cut.mp4 + edit decision list
  → transcribe.py
  → transcript.json
  → meaning.py + autoplan.py
  → beats.json + plan.json
  → longform.py
  → HyperFrames project
  → HyperFrames check → render
  → review.py

REEL
Source video
  → reframe.py
  → frame.mp4 + frame.json
  → jumpcut.py
  → clip.mp4 + edit decision list
  → transcribe.py
  → transcript.json
  → choose style
  → optional HyperFrames background removal
  → build_reel.py + meaning.py + reelkit.py + style module
  → HyperFrames project
  → HyperFrames check → render
  → review.py
```

The integration boundaries are `kit/kino:100–146,187–238`.

### 1.1 Public command-line interface

`kit/kino` is an executable Python script. Its actual argument parser is at lines 149–175. That parser includes flags omitted from the introductory help text.

| Command | Behaviour |
|---|---|
| `kino doctor` | Checks executables and Whisper model availability. Exits 0 or 1. |
| `kino styles` | Discovers and lists reel modules, their descriptions and cutout requirements. |
| `kino hash NAME` | Prints individual and combined job fingerprints. |
| `kino edit VIDEO` | Runs the long-form pipeline. |
| `kino reel VIDEO` | Runs the portrait pipeline. |

Both editing commands require the positional video argument, including when reusing earlier work.

| Flag | `edit` | `reel` | Behaviour |
|---|:---:|:---:|---|
| `--name NAME` | ✓ | ✓ | Explicit work, project and output name. |
| `--title TEXT` | ✓ | | Optional title, split at `\|` into two lines. |
| `--speaker auto\|left\|center\|right` | ✓ | | Default `auto`. |
| `--plan-only` | ✓ | | Stop after planning. |
| `--from-plan` | ✓ | | Skip cutting, transcription and planning. |
| `--from-transcript` | ✓ | ✓ | Reuse an existing cut and corrected transcript. |
| `--style NAME` | | ✓ | Default `auto`. |
| `--start S` | | ✓ | Source start in seconds, default 0. |
| `--length L` | | ✓ | Duration in seconds, default 0 meaning through the end. |
| `--no-render` | ✓ | ✓ | Build and check the project, then stop. |
| `--verbose` | ✓ | ✓ | Stream subprocess output directly instead of capturing it in the job log. |
| `-h`, `--help` | ✓ | ✓ | Standard argparse help, also available on the other commands. |

Without `--name`, the basename is lowercased, non-alphanumeric sequences become hyphens, edge hyphens are removed, and the result is truncated to 40 characters. The fallback is `video`. An explicit name bypasses that transformation. `kit/kino:187–205`.

### 1.2 Source file inventory

| File | Lines | Responsibility |
|---|---:|---|
| `kit/kino` | 242 | CLI, preflight, subprocess sequencing, logging, output paths and fingerprint. |
| `kit/install.sh` | 74 | Folder setup, skill copying, agent instruction pointers, tool checks and Whisper download. |
| `kit/HOSTS.md` | 43 | Supported execution hosts and reproducibility claims. |
| `kit/AGENTS.md` | 19 | Instructions intended for agents operating the CLI. |
| `scripts/jumpcut.py` | 173 | Silence detection, range subtraction, edit decision list, FFmpeg cuts, dissolves and voice processing. |
| `scripts/reframe.py` | 81 | Motion-centred portrait crop and source conversion. |
| `scripts/transcribe.py` | 187 | Local Whisper transcription, retries and JSON/text output. |
| `scripts/roman.py` | 646 | Hindi transliteration, loanword dictionaries and exact-match tests. |
| `scripts/roman_tests.json` | 2,134 | Test fixture. There are 2,135 logical lines because the last line lacks a newline. |
| `scripts/meaning.py` | 385 | Sentence grouping, concept recognition, numbers, classification, emphasis and sound decisions. |
| `scripts/autoplan.py` | 459 | Long-form speaker detection, theme selection, event scheduling and automatic plan repair. |
| `scripts/longform.py` | 1,168 | Long-form plan validation, layout, animation and project generation. |
| `scripts/build_reel.py` | 108 | Reel style discovery, automatic selection, dispatch and project assembly. |
| `scripts/reelkit.py` | 318 | Shared reel context, captions, cutaways, HTML composition, sound scheduling and asset copying. |
| `scripts/icons.py` | 540 | SVG icon definitions, geometry validation and contact sheets. |
| `scripts/review.py` | 67 | Output measurements and frame contact sheet. |
| `scripts/webapi.py` | 85 | Pyodide-facing Python API for browser execution. |
| `scripts/styles/__init__.py` | 0 | Empty package initializer. |
| `tools/jumpcut.py` | 173 | Byte-identical copy of `kit/scripts/jumpcut.py`. |

The fourteen style files are inventoried separately in section 3.

The kit also includes the following documentation and example files.

| File under `kit/skills/` | Lines |
|---|---:|
| `longform-explainer/SKILL.md` | 193 |
| `longform-explainer/examples/plan.example.json` | 55 |
| `longform-explainer/references/plan-reference.md` | 131 |
| `semantic-match/SKILL.md` | 67 |

There are generated CPython 3.15 bytecode caches in `kit/__pycache__/`, `kit/scripts/__pycache__/` and `kit/scripts/styles/__pycache__/`. They are generated artifacts, with no separate source-level interface.

### 1.3 Internal command-line interfaces

These scripts can be called independently of `kino`.

| Script | Arguments |
|---|---|
| `jumpcut.py` | `SRC OUT`, `--noise` −35, `--min-silence` 0.6, `--pad` 0.12, `--min-keep` 0.25, `--drop RANGES`, `--fps` 30, `--crf` 16, `--plan`, `--xfade` 0, `--teaser RANGE`, `--voice`. Lines 55–69. |
| `reframe.py` | `SRC OUT`, `--start` 0, `--length` 0, `--json PATH`. Lines 44–51. |
| `transcribe.py` | `SRC OUT_DIR`, `--lang` `hi`, `--model PATH`. Lines 102–108. |
| `roman.py` | Text arguments, `-` for stdin, `--test`, `-h` or `--help`. Lines 631–646. |
| `meaning.py` | `TRANSCRIPT_JSON OUTPUT_JSON`. Lines 369–385. |
| `autoplan.py` | `TRANSCRIPT PLAN`, `--video`, `--speaker auto\|left\|center\|right`, `--channel`, `--title`, `--beats`. Lines 425–434. |
| `longform.py check` | `PLAN [--transcript PATH]`. |
| `longform.py build` | `PLAN --video PATH --project DIR [--transcript PATH]`. |
| `longform.py guide` | `VIDEO OUT`, writes a frame with a thirds grid. |
| `longform.py times` | `PLAN --project DIR`, prints a HyperFrames snapshot command. The four subcommands are defined at lines 1063–1080. |
| `build_reel.py` | `--style`, `--video`, `--transcript`, `--project`, `--cutout`, `--channel`, `--speaker-x` 0.5, `--list`, `--choose`, `--needs-cutout STYLE`. Lines 64–103. |
| `icons.py` | `--list`, `--sheet PATH`, `--sheet-svg PATH`, `--check`, `--verbose`, `--px` 56, `--cols` 10, `--names` comma-separated. Lines 513–540. |
| `review.py` | `VIDEO SHEET_JPG [--reel]`. Lines 17–23. |

Important controls available only through lower-level scripts include language, model selection, manual deletions, teaser insertion, channel name, silence parameters and a supplied subject matte.

### 1.4 Cutting and framing

**Reframing.** `reframe.py:17–41,52–77` probes the source and samples up to 40 grayscale frames at 96×54. It sums absolute frame differences by column, ignoring the top sixth, and uses the weighted horizontal centroid as the speaker location.

For footage wider than approximately 9:16, it crops a source-height portrait window around that centroid. Other footage is scaled to cover and centre-cropped. Output is 1080×1920, 30 fps, YUV420P, libx264 CRF 15 medium, AAC 192 kb/s at 48 kHz.

There is no face detector in this CLI stage.

**Cutting.** `jumpcut.py:26–108` uses FFmpeg `silencedetect`, parses its stderr, preserves padding around speech, removes short fragments and snaps boundaries to frames. It can subtract additional source ranges and duplicate a teaser at the beginning.

The wrapper overrides the standalone defaults.

| Parameter | Long form | Reel |
|---|---:|---:|
| Silence threshold | −30 dB | −32 dB |
| Minimum silence | 1.0 s | 0.45 s |
| Padding per side | 0.25 s | 0.12 s |
| Requested dissolve | 0.10 s | 0.06 s |
| Actual dissolve at 30 fps | 3 frames | 2 frames |
| Minimum retained segment | 0.25 s | 0.25 s |
| CRF | 15 | 15 |
| Voice processing | Enabled | Enabled |

`kit/kino:107–109,215–217`, `jumpcut.py:86–101`.

The dissolve path opens one seeked FFmpeg input per segment and chains `xfade` with triangular `acrossfade`. The hard-cut path uses `select`, `aselect` and timestamp regeneration. Both encode libx264 medium, GOP 30, YUV420P, AAC 256 kb/s at 48 kHz and `+faststart`. `jumpcut.py:113–169`.

### 1.5 Files exchanged between stages

Jobs are addressed relative to the current working directory.

```text
work/NAME/
  kino.log
  frame.mp4                 reel
  frame.json                reel
  clip.mp4                  reel
  clip.mp4.edl.json         reel
  subject.webm              cutout styles
  cut.mp4                   long form
  cut.mp4.edl.json          long form
  transcript.json
  transcript.txt
  beats.json                automatic long form
  plan.json                 automatic long form
  review.jpg

hyperframes/NAME/
  index.html
  hyperframes.json
  package.json
  meta.json
  assets/
    fonts/
    sfx/
    cut.mp4                 long form
    clip.mp4                reel
    clip-silent.mp4         reel
    subject.webm            when supplied

Edited-video/NAME.mp4
```

The automatic commands do not create an SRT, VTT, separate captions track, background music track or publishing manifest.

#### `frame.json`

`reframe.py:72–75`.

```json
{
  "speaker_x": 0.48,
  "source": [1920, 1080],
  "start": 10.0,
  "length": 32.0
}
```

`speaker_x` is the normalized horizontal position after cropping.

#### `*.mp4.edl.json`

`jumpcut.py:90–106`. Times are seconds.

```json
{
  "source": "raw/example.mp4",
  "source_duration": 100.0,
  "cut_duration": 87.2,
  "xfade": 0.1,
  "segments": [
    {
      "src_in": 1.0,
      "src_out": 8.0,
      "cut_in": 0.0,
      "teaser": false
    }
  ]
}
```

The next segment's `cut_in` accounts for dissolve overlap. For reels, the EDL refers to `frame.mp4`, so mapping back to the original also requires the framing start offset.

#### `transcript.json`

`transcribe.py:124–158`.

```json
{
  "source": "clip.mp4",
  "duration": 32.0,
  "words": [{"t": 0.4, "w": "AI"}],
  "cues": [{"a": 0.2, "b": 2.8, "text": "AI के बारे में"}],
  "problems": [{"from": 12.0, "to": 24.6, "why": "..."}]
}
```

Words have onset timestamps only. They do not carry end times, confidence scores or speaker identifiers. Cues come from a separate transcription pass.

`transcript.txt` groups timestamped words into roughly six-second lines, followed by sentence cues and problem stretches. `transcribe.py:160–183`.

#### `beats.json`

`meaning.py:335–366`, `autoplan.py:441–447`.

```json
{
  "version": 1,
  "beats": [
    {
      "i": 0,
      "a": 0.4,
      "b": 2.9,
      "text": "AI ke baare mein",
      "kinds": ["statement"],
      "graphic": "type",
      "motion": "fade",
      "sound": null,
      "sound_t": 0.4,
      "emphasis": {"word": "baare", "t": 1.2},
      "numbers": [{"text": "40 lakh", "t": 1.4}],
      "concepts": [
        {
          "name": "ai",
          "icon": "chip",
          "label": "AI",
          "sound": "click",
          "word": "AI",
          "t": 0.4
        }
      ],
      "words": [{"t": 0.4, "w": "AI"}]
    }
  ]
}
```

This illustrates the field structure. Individual fields depend on the recognized sentence. `emphasis` can be null. Browser-supplied hints can add `hinted: true`.

`meaning.py:35–79` contains 43 concept entries. Classification combines lexical triggers, number extraction, question words and short-phrase markers. The supported kinds are question, number, compare, list, process, verdict-no, verdict-yes, emphasis and statement. A beat can have multiple kinds, with the first controlling its default graphic and sound. `meaning.py:109–119,128–231`.

The reel pipeline computes these beats in memory. It does not persist `beats.json` through `kino reel`.

#### `plan.json`

The long-form planner emits a JSON object of this form. `autoplan.py:258–405`.

```json
{
  "channel": "",
  "theme": "cream",
  "speaker": "center",
  "type_side": "right",
  "panel_side": "left",
  "events": [
    {
      "type": "say",
      "at": 0.3,
      "end": 4.0,
      "variant": "stack",
      "lines": [{"t": 0.4, "text": "AI", "style": "big"}]
    }
  ]
}
```

`speaker` can also be an `{x,y}` object with normalized coordinates. The builder adds `duration` and `_video` internally. Those are absent from the normal automatic plan file. `longform.py:124–130,1128–1158`.

| Event | Principal fields |
|---|---|
| `title` | `at`, `dur`, `line1`, optional `line2`, `accent` |
| `lower_third` | `at`, `dur`, `name`, optional `topic` |
| `chapter` | `at`, `n`, `title`, `variant` |
| `say` | `at`, `end`, `lines[{t,text,style}]`, `variant` |
| `card` | `at`, `end`, `tag`, `heading`, optional `text`, `stamp{t,text}`, `variant` |
| `panel` | `at`, `end`, `tag`, `rows[]` |
| `recap` | `heading`, `points[]`, automatically placed after the source |

`longform.py:250–353,649–755,943–962`.

Panel rows support the following structures. `longform.py:380–477`.

| Row | Content |
|---|---|
| `hero` | `object`, `label`, `t` |
| `tiles` | Two or three `{icon,label,t}` items |
| `question`, `quote` | `text`, `t`, optional `mark`, `mark_t` |
| `stat` | `value`, `t`, optional `tag`, `sub` |
| `compare` | `left` and `right` objects with title, value, time and optional subtext, icon or calendar/clock visual. Optional `winner`, `winner_t`. |
| `flow` | Three or four `{icon,label,t}` nodes and optional timed note |
| `lists` | Left and right boxes with `tag`, `tone` and timed text items |
| `chat` | One to three `{who,text,t}` bubbles, optional labels |

The automatic planner generates hero, tiles, question, stat and quote rows. Compare, flow, lists and chat are implemented in the builder for manually provided plans. `autoplan.py:198–255`.

The six themes are `midnight`, `money`, `kitchen`, `power`, `story` and `cream`. Concept-family counts determine the selection. `autoplan.py:28–68`.

Long-form scheduling includes an opening statement, optional title, chapter targets approximately every 75 seconds for videos over 150 seconds, dense 12–40 second panel windows, verdict and number cards, selected callouts and an optional recap. The recap adds 4.6 seconds. `autoplan.py:266–403`, `longform.py:26,644–646`.

#### HyperFrames project metadata

`reelkit.py:288–318`, `longform.py:1136–1160`.

- `package.json` contains the job name, private/module flags and pinned HyperFrames check/render scripts.
- `hyperframes.json` contains the HyperFrames schema URL, GitHub registry URL, composition and asset paths, and `media.autoProxy: true`.
- `meta.json` contains `id` and `name`.
- `index.html` contains the full composition and animation program.

### 1.6 How frames and audio are produced

**Graphics.** Text is HTML rendered with CSS and local WOFF2 fonts. Diagrams and icons are inline SVG. GSAP 3.15.0 drives a paused timeline registered as `window.__timelines["main"]`. The builders generate animations as JavaScript strings.

`reelkit.py:197–235,251–279`, `longform.py:481–614,999–1034`.

The reel layer order is:

1. Main footage in `#cam`.
2. Style-supplied `under` markup.
3. Optional transparent `subject.webm`.
4. Style-supplied `over` markup.
5. Timed audio elements.

The style returns CSS, markup, JavaScript, cutout behaviour, optional base styling and extra sound events. `reelkit.py:4–30,238–276`.

The long-form builder uses a 1920×1080 root, cover-scaled footage, gradients and positioned graphic elements. Its camera alternates between a wide view and a 1.06× crop, with a further 0.02 scale drift and horizontal shifts to clear panels. `longform.py:965–993,1017–1029`.

`styles/threed.py` additionally creates a WebGL canvas and imports Three.js. A GSAP clock drives explicit scene rendering, with a HyperFrames readiness promise. `threed.py:390–397,629–675,678–705,907–939`.

**Audio.** Voice cleanup is performed before transcription.

```text
highpass 75 Hz
→ afftdn, noise reduction 10, noise floor −45
→ compressor, threshold −20 dB, ratio 3
  attack 8, release 120, makeup 2
→ loudnorm, I −14 LUFS, TP −1.5, LRA 9
```

`jumpcut.py:111–112`.

The main video carries voice at volume 1. Extra footage views use an FFmpeg-generated video-only copy because the renderer can mix audio from additional video sources even when marked muted. `reelkit.py:26–28,300–306`.

Reel sound effects are timed `<audio>` clips, normally at volume 0.35 for clicks, pop and key presses, or 0.2 for other effects. Missing files and events extending past the composition are skipped. `reelkit.py:238–249`.

Long form schedules individual sound clips on four rotating tracks with volumes chosen by the event builder. `longform.py:632–642,666,693,735–736,752,801,810,962`.

**Final encoding.** Both pipelines execute:

```text
npx --yes hyperframes@0.10.33 render -o OUTPUT -q delivery --quiet
```

The final capture, audio mixing and encoder implementation are delegated to that external package. The kit does not specify the final encoder's CRF, bitrate, pixel format or mux settings. The six existing media probes below establish the formats of those particular files.

There is no final explicit loudness-normalization pass after sound-effect mixing.

## 2. External dependencies

### 2.1 Local engine and installer

| Dependency | Pin or size | Source specified in repository | Licence stated locally |
|---|---|---|---|
| Python 3 | Unpinned | Homebrew `python` suggested | Unstated |
| Python third-party packages | None required by the local kit | All Python imports are standard library or local modules | — |
| Bash | Unpinned | System shell | Unstated |
| FFmpeg and ffprobe | Unpinned | Homebrew `ffmpeg`, also winget/apt mentioned | Unstated |
| libx264 | FFmpeg build-dependent | Through FFmpeg | Unstated |
| AAC encoder | FFmpeg build-dependent | Through FFmpeg | Unstated |
| libvpx-vp9 decoder | FFmpeg build-dependent | Through FFmpeg | Unstated |
| whisper.cpp / `whisper-cli` | Unpinned | Homebrew `whisper-cpp` or `github.com/ggerganov/whisper.cpp` | No separate whisper.cpp licence stated |
| Whisper large-v3-turbo GGML | About 1.6 GB | Hugging Face, URL below | Site credits Whisper as MIT |
| Node.js and npx | Unpinned for kit | Homebrew `node` | Unstated |
| HyperFrames | `0.10.33` | npm through `npx --yes` | Unstated |
| HyperFrames background-removal model | Identity, revision and size unspecified | Managed by external `remove-background` implementation | Unstated |
| GSAP | `3.15.0` | jsDelivr | Standard no-charge licence in site lockfile |
| Three.js | `0.184.0` | jsDelivr | Unstated in the kit |
| `curl` | Unpinned | System program | Unstated |
| `bc` | Unpinned | Homebrew suggestion, checked only by installer | Unstated |
| Homebrew | Unpinned | `https://brew.sh` | Unstated |

Sources include `kit/install.sh:44–68`, `kit/kino:36–38,74–85,119–143`, `transcribe.py:32–54,110–111`, `styles/threed.py:208–219,678`, `site/src/pages/studio.astro:101`, `site/package-lock.json:3940–3946`.

The installer also invokes ordinary filesystem and shell utilities including `dirname`, `basename`, `mkdir`, `rm`, `cp`, `grep`, `chmod`, `ln`, `ls`, `wc` and `tr`. `kit/install.sh:7–46`.

The exact speech model download URL is:

```text
https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin
```

It is downloaded from `main`, with no checksum or immutable revision. The installer accepts a pre-existing file larger than 1,000,000,000 bytes. `kit/install.sh:57–65`.

There is no `kit/models/` directory or `work/` directory in this checkout.

The two renderer script URLs are:

```text
https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js
https://cdn.jsdelivr.net/npm/three@0.184.0/+esm
```

The project metadata also references `https://hyperframes.heygen.com/schema/hyperframes.json` and `https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry`. `reelkit.py:256,309–310`.

### 2.2 Bundled fonts

I parsed the embedded WOFF2 font name tables. All thirteen files contain an Open Font License URL, either `scripts.sil.org/OFL` or `openfontlicense.org`. The table gives their embedded font versions. The folder provides no original download URLs, package pins or separate font licence documents.

| File under `kit/assets/fonts/` | Font version |
|---|---|
| `anton-latin-400-normal.woff2` | 2.116 |
| `bricolage-grotesque-latin-800-normal.woff2` | 1.001 |
| `caveat-latin-700-normal.woff2` | 2.000 |
| `figtree-latin-600-normal.woff2` | 2.002 |
| `figtree-latin-700-normal.woff2` | 2.002 |
| `geist-mono-latin-500-normal.woff2` | 1.701 |
| `instrument-serif-latin-400-italic.woff2` | 1.000 |
| `inter-tight-latin-300-normal.woff2` | 3.004 |
| `inter-tight-latin-400-normal.woff2` | 3.004 |
| `inter-tight-latin-800-normal.woff2` | 3.004 |
| `playfair-display-latin-700-italic.woff2` | 1.203 |

The entire contents of `kit/assets/vendor/` are:

| File | Font version | Embedded licence reference |
|---|---|---|
| `fonts/instrument-serif-latin-400-normal.woff2` | 1.000 | OFL |
| `fonts/playfair-display-latin-800-normal.woff2` | 1.203 | OFL |

Reels discover normal font assets by filename. Long form declares ten font faces explicitly. Collage copies and declares the additional vendor fonts. `reelkit.py:215–225`, `longform.py:482–491`, `styles/collage.py:34–36,124–145`.

These are Latin subsets. There is no bundled Devanagari font.

### 2.3 Sound effects

The complete `kit/assets/sfx/` inventory is:

| File | Media information | Scheduled duration |
|---|---|---:|
| `click-soft.mp3` | 256 kb/s, 44.1 kHz stereo | 0.36 s |
| `click.mp3` | 256 kb/s, 44.1 kHz stereo | 0.36 s |
| `pop.mp3` | 256 kb/s, 48 kHz stereo | 0.60 s |
| `sparkle.mp3` | 256 kb/s, 44.1 kHz stereo | 0.47 s |
| `whoosh-short.mp3` | 256 kb/s, 44.1 kHz stereo | 0.57 s |

The scheduled durations are constants in `reelkit.py:64` and `longform.py:636`. `click.mp3` and `click-soft.mp3` are byte-identical.

`skills.md:292` describes the separate `work/assets/sfx/` library as Pixabay-licensed and refers to `CREDITS.md`. Neither that credits file nor per-effect attribution and original download URLs are present under `kit/assets/`. The licence of each bundled MP3 therefore cannot be established from its own accompanying files.

The engine also recognizes `whoosh`, `chime`, `impact-bass-1`, `key-press` and `riser`, which are absent. Some styles substitute available sounds. `styles/marquee.py:45,159–177`.

No music file is bundled. `skills.md:299`.

### 2.4 In-browser engine dependencies

These belong to `site/`, outside the local CLI.

| Dependency | Version or size | Distribution and locally stated licence |
|---|---|---|
| Pyodide | `314.0.8` | npm, copied to `/studio/pyodide/`, MPL-2.0 |
| Transformers.js | `@huggingface/transformers 4.3.2` | npm, Apache-2.0 |
| MediaPipe Tasks Vision | `1.3.0` | npm, Apache-2.0 |
| MediaPipe WASM | Approximately 15 MB | jsDelivr, same version |
| BlazeFace short-range | float16 revision 1, approximately 230 kB | Google model storage, Apache-2.0 according to code |
| Mediabunny | `1.66.7` | npm, MPL-2.0 |
| GSAP | `3.15.0` | npm copied to `/studio/vendor/`, standard no-charge licence |
| ONNX Runtime Web | `1.31.0-dev.20260914-8d85527a0` | jsDelivr, MIT, WASM approximately 27 MB |
| Liquid AI LFM2.5-350M director | Fine-tuned `director-v1`, q4f16 | Same-origin `/models/director-v1`, LFM Open License v1.0 |
| `python-minifier` and `uv` | Unpinned | Optional build-time engine minification, licence unstated |
| `zip` | Unpinned | System program for packaging the Python engine, licence unstated |

Sources are `site/package.json:16–31`, `site/package-lock.json:1260,1858,3940,4491,5533–5539,5709`, `site/scripts/sync-studio.sh:15–42`, `site/src/studio/clip.ts:38–64`, `director.worker.ts:1–15,29–35`.

The director's thirteen ONNX files are present and total **255,149,444 bytes**. `PLAN.md:23` describes the hosted model as 246 MB. The on-disk number above counts the ONNX directory only.

The face model URL is:

```text
https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite
```

The browser speech models come from Hugging Face. The UI includes measured download estimates by device.

| Hugging Face model | WebGPU fp16 | WebGPU without fp16 | CPU |
|---|---:|---:|---:|
| `onnx-community/whisper-base_timestamped` | 209 MB | 209 MB | 139 MB |
| `onnx-community/whisper-small_timestamped` | 413 MB | 589 MB | 513 MB |
| `onnx-community/whisper-large-v3-turbo_timestamped` | 566 MB | 762 MB | 762 MB |

`site/src/studio/whisper.worker.ts:23–42`, `app.ts:422–447`. The site credits Whisper as MIT. Separate licences for the three ONNX conversions are not recorded in these files.

The browser also requires WebCodecs, Canvas, Web Audio, IndexedDB and, for the director, WebGPU.

The containing site declares Astro 7.5.0 (MIT), four Fontsource packages at 5.3.1 (OFL-1.1), Cloudflare Workers types 5.20261209.1, Wrangler 4.173.1 (both MIT or Apache-2.0), and TypeScript `^7.0.2` (Apache-2.0). `site/package.json:16–31`, `site/package-lock.json:708,1209–1244,2939,6136,6594`.

The Remotion dependencies and OpenCut fork are covered in section 7.

**Repository licence boundary.** There is no kit-wide licence file under `kit/`. The site terms permit editing personal and commercial videos and expressly restrict copying, reselling or republishing the code, styles or engine. `site/src/pages/terms.astro:11–16`. The folder alone does not establish Studio's authorization to redistribute the kit.

## 3. Every reel style

All styles receive a prepared portrait video, duration and transcript-derived context. The position column distinguishes a useful horizontal coordinate from an actual face track.

The common `Ctx` builds word end times, emphasis flags, caption groups, moments, sounds and cutaways. `reelkit.py:71–186`.

**Eight styles require a subject cutout. Six run without one.**

| File under `kit/scripts/styles/` | Lines | Required inputs beyond clip and transcript | What it draws |
|---|---:|---|---|
| `billboard.py` | 219 | Cutout, speaker X | Large lime lowercase word behind the head, white lead-in, lower caption, sideways blur, question marks, strikes and camera punches. Lines 1–21,38–79,80–219. |
| `cinematic.py` | 664 | Cutout, speaker X | Dark blurred footage, gold words behind the subject, HUD ring, concept chips, mixed serif captions, flash/punch effects and designed interludes. Lines 1–23,176–403,404–577,663–664. |
| `collage.py` | 514 | Speaker X. Cutout optional. Two vendor fonts. | Torn-paper sheets, taped photo card, sticker icons, maps, clocks, diagrams, figures, verdict stamps and paper-strip captions. Uses a second silent video without a matte. Lines 1–36,124–145,473–514. |
| `data.py` | 284 | Speaker X | Dark grid, rounded footage card, timed counters, percentage cells, proportional bars, comparisons, number-history chips and captions. Lines 1–24,95–139,259–284. |
| `editorial.py` | 222 | Speaker X | Cream page, moving tilted footage card, sentence typography appearing by word, coral italic emphasis, rings, underlines and markers. Lines 1–19,55–105,170–222. |
| `explainer.py` | 769 | Speaker X | Diagram panel above the speaker, line icons, arrow chains, comparisons, question cards, verdicts, counters, progress bar and timed captions. Lines 1–28,364–625,668–769. |
| `layercut.py` | 38 | Cutout, speaker X through cinematic | Chrome typography, blue chips, white wave, person-icon arcs, gauges and striped interludes. Delegates to `cinematic.build_text_behind`. Lines 1–38 and `cinematic.py:578–662`. |
| `marquee.py` | 365 | Cutout, speaker X | Desaturated source, scrolling blue word bands behind the subject, outlined opposing bands, keyword chips and dark caption plates. Lines 1–29,103–158,243–365. |
| `minimal.py` | 164 | Speaker X | Thin captions, side emphasis, wide/close crops, number cards, question polaroids and torn-paper list/compare cutaways. Lines 1–12,57–113,133–164. |
| `monitors.py` | 364 | Cutout, speaker X, alpha-derived face track | Side-by-side SOURCE and PROGRAM views, changing matte and background treatments, face brackets, coordinate readout, timecodes and progress bars. Lines 1–24,78–102,174–207,313–364. |
| `retro.py` | 311 | Cutout. No explicit face-coordinate lookup. | Target rings, sunbursts, halftone, checkerboard and spotlight backdrops, poster words, ticket captions, grain and full-screen poster beats. Lines 1–28,79–149,150–311. |
| `threed.py` | 940 | Cutout, speaker X or alpha-derived median, WebGL | Three.js backdrop with coin, clock, chart, rocket, bulb, processor, heart, lock, globe or battery, reactive levels, orbiting elements, search pills, cards and captions. Lines 1–33,166–257,321–397,440–621,678–940. |
| `wine.py` | 340 | Cutout, speaker X | Wine backdrop, glass frame, white headline, gold chips and captions, black neon graph interludes and tan orbital question/list graphics. Lines 1–26,79–140,141–340. |
| `yellow.py` | 306 | Speaker X for camera origin | Neon captions and chest words, pale-yellow graph-paper cutaways, olive sequential type, dark cards, counters, concept icons and final punch line. Lines 1–24,54–100,210–306. |

The X coordinate defaults to 0.5 in the standalone builder. A separately supplied face-coordinate file is unnecessary. The cutout tracker reads the matte path from `sys.argv`, samples alpha bounding boxes at 10 Hz, estimates the face centre 570 pixels below the head top, smooths five samples and falls back to fixed coordinates. `threed.py:184–257`, `monitors.py:174–181`.

### Automatic style selection

`build_reel.py:36–61` applies the first matching rule:

| Priority | Condition | Result |
|---:|---|---|
| 1 | At least two number beats | `data` |
| 2 | At least two process/list beats, or learn/steps/idea concepts | `explainer` |
| 3 | Money, salary, company or growth | `wine` |
| 4 | AI, tech, code, phone, data or internet | `marquee` |
| 5 | At least three verdict/emphasis beats | `retro` |
| 6 | At least two question beats | `editorial` |
| 7 | Unconditional | `cinematic` |
| 8 | Unconditional fallback | `minimal` |

With the current files, the cinematic rule wins before the minimal fallback. The other styles require an explicit choice. The browser separately replaces automatically selected cutout styles with `minimal`.

## 4. Determinism and checks

### 4.1 What the reproducibility claim covers

The stated claim is that different agent models produce the same output when they invoke the same fixed scripts. `kit/kino:23–25`, `kit/HOSTS.md:30–43`.

The mechanisms are:

- Fixed cut thresholds and frame rounding.
- Whisper with four threads and temperature fallback disabled.
- Fixed dictionaries and semantic rules.
- Deterministic sentence ordering and scheduling.
- SHA-1-derived variant choices, with repeat avoidance in long form.
- GSAP animations driven by explicit times.
- Generated geometry based on supplied values or deterministic formulas.

Relevant code is `transcribe.py:71–79`, `autoplan.py:50–68`, `reelkit.py:163–180`, `styles/threed.py:321–327,907–939`.

`HOSTS.md:10–15` reports testing Claude Code, Codex, Antigravity and direct terminal use. It reports matching long-form fingerprints for Codex and Antigravity against Claude. Gemini CLI and several other hosts are listed as untested.

`HOSTS.md:39–43` acknowledges hardware-dependent transcription and manual plan changes. Its statement that agents still write reel styles conflicts with the current automated style dispatcher in `build_reel.py:23–103`.

### 4.2 Job fingerprint

`kit/kino:88–97,136–146,182–185,227–238`.

| Mode | Bytes included in order |
|---|---|
| Long form | `work/NAME/plan.json`, then `hyperframes/NAME/index.html` |
| Reel completion | `work/NAME/transcript.json`, then `hyperframes/NAME/index.html` |
| Standalone `kino hash NAME` | Always the long-form selection |

Each file gets a SHA-256 digest truncated to 16 hexadecimal characters. The aggregate is the first 16 hexadecimal characters of SHA-256 over the concatenated file bytes.

Missing files are silently omitted. A nonexistent job still produces the digest of empty input.

The fingerprint excludes the original video, prepared video, EDL, cutout, fonts, sounds, tool and model binaries, renderer version actually executed, environment and final output file. It does not establish that two videos are visually or byte-for-byte identical.

### 4.3 Plan validation

`longform.py:192–477` implements the plan checker.

It checks:

- Speaker coordinates and graphic-side selection.
- Estimated face clearance.
- Valid theme, event types and required keys.
- Event ordering and nested timestamps.
- Caption line count, character limits and estimated height.
- Minimum durations of 2 seconds for `say`, 4 for `card`, 12 for `panel`.
- Two to four panel rows and estimated total height up to 950 pixels.
- Row-specific field limits, icon names, object names and variants.
- Overlap within the designated display areas.

Warnings include panel fill below approximately 600 pixels, unmatched spoken text and uncovered stretches longer than 25 seconds.

The spoken-word comparison reduces words to approximate consonant skeletons, compares against transcript words from five seconds before to ten seconds after, and accepts equality, certain substrings or sequence similarity of at least 0.75. A matching fraction below 0.6 produces a warning. No nearby words yields a passing fraction. `longform.py:93–121,217–222`.

`autoplan.py:408–422` removes the first event implicated in a checker error and retries up to 60 times. It does not preserve a list of removed events.

### 4.4 HyperFrames checks

Both paths run external `hyperframes check` after generating HTML. A nonzero exit stops the wrapper. `kit/kino:134–139,224–230`.

The implementation of this external checker is outside `kit/`. The kit supplies layout annotations, including explicit allowances for occlusion, overlap and safe-zone exceptions. `reelkit.py:52–55`, `styles/collage.py:470–511`, `styles/monitors.py:324–329`.

`longform.py times` selects up to 27 sample timestamps and prints a snapshot command. It does not execute visual review itself. `longform.py:1082–1107`.

### 4.5 Finished-video checks

`review.py:17–63` performs these checks.

| Measurement | Passing condition |
|---|---|
| Video stream | Present and parseable |
| Dimensions | 1920×1080 long form, 1080×1920 reel |
| Frame rate | Reported `r_frame_rate` within 0.01 of 30 fps |
| Audio | Present |
| Audio/video duration difference | At most 0.06 seconds |
| Integrated loudness | −16.5 through −13.0 LUFS |
| True peak | At most −0.9 dBFS |
| Frame sheet | FFmpeg successfully writes the JPEG |

Loudness is measured with FFmpeg `ebur128=peak=true`.

The reel sheet uses 8×3 frames at width 216. Long form uses 8×6 at width 384. Sampling intervals are rounded from duration divided by 24 or 48, with minimum intervals of one or two seconds.

The script prints `PASS`, `FAIL`, `INFO`, `RESULT` and a note that nobody has listened to the audio. It exits 1 if any check fails.

It does not inspect image content, detect actual lip sync, identify frozen or black frames, validate captions, compare expected duration against the EDL, verify factual claims, or confirm constant frame cadence.

### 4.6 Tests

| Test or verification | How it is run | Coverage |
|---|---|---|
| Romanization fixture | `python3 kit/scripts/roman.py --test` | Weighted and distinct exact matches, manual words, rule-only results, misheard diagnostics and sentences. |
| Icon geometry | `python3 kit/scripts/icons.py --check` | SVG elements, bounds and centring. `--verbose` prints every result. |
| Long-form validation | `python3 kit/scripts/longform.py check PLAN --transcript TRANSCRIPT` | Plan structure, timing and heuristic layout. |
| HyperFrames check | `npx --yes hyperframes@0.10.33 check` in a generated project | External project validation. |
| Delivery review | `python3 kit/scripts/review.py VIDEO SHEET [--reel]` | The measurements above. |
| Editor lint/type check | `npm run lint` in `editor/` | ESLint and TypeScript. |

`icons.py:487–509` samples geometry, allows specific SVG primitives, flags paths outside the approximate 2–22 coordinate range in a 24-unit canvas, and flags off-centre geometry.

I found no automated fixture suite for cutting, reframing, semantic classification, planning, style rendering, background removal, review parsing or end-to-end video equivalence in the requested engine sources. The existing `test-*.mp4` files are media examples.

I did not execute any of these checks.

## 5. Transcription and Hinglish

### 5.1 Local Whisper processing

`transcribe.py:25–48,71–89,102–158`.

The expected model is `ggml-large-v3-turbo.bin`. Search order is:

1. `--model`.
2. `WHISPER_MODEL`.
3. `work/models/ggml-large-v3-turbo.bin`.
4. `kit/models/ggml-large-v3-turbo.bin`.
5. `~/.cache/whisper.cpp/ggml-large-v3-turbo.bin`.

FFmpeg extracts 16 kHz mono WAV. The transcription command uses:

```text
whisper-cli
  -m MODEL
  -f WAV
  -l hi
  -mc 0
  -t 4
  -nf
  -np
  -ojf
  -of PREFIX
```

The sentence pass adds `-ml 70 -sow -et 2.2`. The word pass uses `-ml 1 -sow`.

The script:

- Transcribes the whole audio for sentence cues.
- Starts a new word window every 12 seconds, reading up to 12.6 seconds.
- Converts Whisper's millisecond offsets to seconds.
- Rounds word starts to 0.1 seconds.
- Retains monotonic starts inside the window boundary.
- Treats mean volume above −45 dB as likely speech.
- Detects repetition when at least eight tokens are present and one occurs more than five times or 40% of the window, whichever threshold is larger.
- Retries sparse or looping speech at +5 dB.
- Records unresolved stretches in `problems` and discards their word timings.
- Retries failed Whisper execution with `-ng` to disable GPU use.

The wrapper always uses the transcription script's Hindi default. English requires calling the lower-level script with `--lang en`.

### 5.2 Romanization

`roman.py` is a local, deterministic transliterator. It has no model, network dependency or third-party Python library.

The processing sequence is:

1. Normalize Unicode, precomposed nukta letters and zero-width characters.
2. Normalize equivalent spellings for dictionary lookup.
3. Look up common Hindi words, fixed Whisper spelling corrections and English loanwords, in that effective order.
4. Split unknown hyphenated words.
5. Parse unknown words into consonant clusters, vowels and modifiers.
6. Apply final and medial schwa deletion.
7. Resolve consonant clusters, vowel lengths, nasal sounds and visarga.
8. Convert Devanagari digits and danda punctuation.

`roman.py:38–196,243–270,276–429,431–533`.

The default `FLAP_R = False` maps ड़ and ढ़ to `d` and `dh`. The dictionaries can emit multiword strings. Latin text is preserved.

The raw transcript remains in Whisper's original script. `meaning.py:234–239,335–366` performs Roman conversion while producing beat text and timed words.

If importing the converter fails, `meaning.py:21–29` silently returns the original text.

### 5.3 Accuracy claims and evidence

| Claim | Location | Qualification |
|---|---|---|
| Romanization test success threshold of 85% | `roman.py:588–609,620–628` | Threshold for the combined scored word count, not a measured result. |
| Browser Whisper base approximately 20% | `site/src/studio/whisper.worker.ts:5–11` | Romanized word comparison on one 32-second creator clip. |
| Browser Whisper small approximately 46% | Same, and lines 90–95 | Improved from approximately 18% with repetition penalty 1.1. |
| Browser Whisper medium approximately 62% | Same, lines 5–11 | Experimental measurement. Medium is absent from the active model map. |
| Browser large-v3-turbo approximately 89% | Same, lines 5–11,90–95 and `PLAN.md:28–31` | Compared against a local large-v3-turbo transcript, rather than independent human ground truth. |
| Director sentence-kind accuracy 74%, previously 34% | `PLAN.md:21–24`, `site/src/studio/director.worker.ts:15` | Classification result, separate from speech recognition and Romanization. |

The Romanization fixture contains:

| Fixture group | Entries | Occurrences |
|---|---:|---:|
| Whisper-aligned word pairs | 179 | 1,045 |
| Manually entered words | 45 | 45 |
| Misheard or misspelled words | 31 | 47 |
| Embedded sentence cases | 20 | 20 |

`roman_tests.json:2–1750,1751–1977,1978–2135`, `roman.py:539–562`.

The fixture uses the hand-written `Edited-video/longform-ai-job-full.srt` and four Whisper runs of the same speech. The scoring denominator is 1,090 words. Misheard words and sentence failures do not affect the final exit threshold.

`roman.py:608–609` explicitly describes the dictionary-assisted score as in-sample. I found no saved result establishing the current converter's actual score or a held-out accuracy measurement for the local CLI.

## 6. How it fails

### 6.1 Wrapper and `STOPPED`

`kit/kino:49–71,187–205`.

- Missing input produces `ERROR: video not found`.
- Failed preflight prints the missing tools and exits with `STOPPED`.
- Each ordinary processing subprocess is run synchronously.
- Default logging combines stdout and stderr in `work/NAME/kino.log`.
- On nonzero exit, the wrapper prints up to 15 matching diagnostic lines and up to 12 additional tail lines, prints `STOPPED at: STEP`, and exits with the subprocess return code.
- A new invocation truncates the log.
- There is no automatic restart from the failed stage.

The wrapper's `--verbose` mode bypasses log capture. The end-of-job summary still reads the log, so successful verbose runs can omit the repeated PASS summary. `kit/kino:50–65,144–146,236–238`.

### 6.2 Specific failure behaviour

| Condition | Actual behaviour | Source |
|---|---|---|
| Invalid reel style | Prints alternatives and exits 2 during the cutout query. | `build_reel.py:77–81`, `kino:115–118` |
| Auto-style subprocess fails | Return code is ignored. Empty stdout becomes `minimal`. | `kino:111–114` |
| Cutout query fails with a code other than 2 | Wrapper can treat it as no cutout required. | `kino:115–127` |
| Missing long-form reuse inputs | Explicit error for `--from-transcript`. | `kino:208–210` |
| Missing reel reuse inputs | Re-runs framing, cutting and transcription. | `kino:104–109` |
| Reel reuse with missing `frame.json` | Subsequent unguarded file open can fail. | `kino:128–129` |
| Source interval at most 0.5 seconds | Rejects it with a message saying the start is past the end. | `reframe.py:53–56` |
| Insufficient motion samples | Returns centre. Completely static footage with enough frames gives a zero centroid. | `reframe.py:30–41`, `autoplan.py:101–113` |
| Whisper returns no cues or words | Explicit transcription failure. | `transcribe.py:154–155` |
| Cues exist but word pass is empty | Transcription succeeds. Meaning analysis iterates words, so usable beats can still be absent. | `transcribe.py:154–158`, `meaning.py:234–302` |
| Automatic plan cannot pass validation | Writes the plan and optional beats, then exits 1. | `autoplan.py:441–455` |
| Invalid plan JSON | Reports file, line and column. | `longform.py:1045–1052` |
| Missing sound effects | Usually skipped or substituted. | `reelkit.py:244–249`, `longform.py:632–640` |
| Missing icon module | Reel icon generation can return empty strings. Long form retains its smaller built-in library. | `reelkit.py:46–50`, `longform.py:27–56` |
| Delivery check fails | MP4 remains on disk, but wrapper exits through `STOPPED`. | `review.py:61–63`, `kino:66–71` |

There are additional unhandled exceptions from malformed probe output, missing JSON keys, invalid numeric values and missing subprocess binaries. Several FFmpeg probe and detection commands read stdout or stderr without checking the return code. `jumpcut.py:22–36`, `reframe.py:17–30`, `build_reel.py:96–99`.

### 6.3 Machine and filesystem assumptions

- The installer insists that the bundle directory be named `kinoedits` and be invoked from its parent. The inspected directory is named `kit`, so installation from this exact layout would fail its name check. `kit/install.sh:7–16`.
- It removes and replaces existing same-named skill directories, appends pointers to agent instruction files, changes executable permissions and creates a symlink. `kit/install.sh:18–42`.
- The wrapper resolves script locations relative to itself. Work and output directories are relative to the caller's current directory. `kit/kino:36–38,196–205`.
- Homebrew and macOS are the main documented setup. No fixed `/Users/apple/...` path appears in the core scripts.
- The Python engine has no declared minimum Python version or requirements lockfile.
- FFmpeg must have the required codecs and filters. Only the hard-cut path retries the older `-filter_complex_script` spelling. `jumpcut.py:140–146,159–168`.
- The CLI requires a functioning Node/npx environment and access to the external HyperFrames renderer.
- The site media-preparation script hard-codes `raw/8d4295cc601c4b5db748b45c6b0eaede.MP4`, which is absent here. `site/scripts/make-media.sh:21`.

### 6.4 GPU and network requirements

| Operation | Requirement |
|---|---|
| Cutting, framing and delivery measurements | FFmpeg CPU-capable paths. |
| Local Whisper | GPU attempted by default, CPU fallback supported. |
| CLI cutout | External HyperFrames local background removal. Its underlying hardware and model requirements are undisclosed in this source. |
| Three-dimensional reel | WebGL-capable rendering environment and Three.js module availability. |
| Standard CLI project rendering | External HyperFrames installation/cache and GSAP availability from jsDelivr. |
| Browser Whisper | WebGPU or ONNX WASM CPU. |
| Browser director | WebGPU required. Runtime catches failures and falls back to rules. |
| Browser face detection | MediaPipe CPU delegate, model and WASM download, motion fallback. |

The CLI is locally processed but is not self-contained for offline installation and rendering.

## 7. The Remotion project in `editor/`

`editor/` is a scaffold with one registered composition.

| File | Lines | Contents |
|---|---:|---|
| `README.md` | 54 | Generic Remotion install, preview, render, upgrade and licence instructions. |
| `package.json` | 33 newline characters | Dependencies, scripts and Node constraints. |
| `remotion.config.ts` | 13 | Rspack, JPEG intermediate frames, output overwrite and two-second premount default. |
| `src/index.ts` | 4 | Registers `RemotionRoot`. |
| `src/Root.tsx` | 9 | Includes `MyComposition`. |
| `src/Composition.tsx` | 25 | Registers `MyComp`, empty props and a component returning `null`. |

`editor/src/Composition.tsx:5–24` defines:

| Property | Value |
|---|---|
| Composition ID | `MyComp` |
| Size | 1280×720 |
| Frame rate | 30 fps |
| Duration | 60 frames, 2 seconds |
| Metadata calculator | Returns `{}` |
| Rendered content | None |

There is no footage loading, transcript reader, plan reader, animation implementation, overlay, audio mixer, style selection or integration with the Python engine.

`editor/remotion.config.ts:1–13` explicitly notes that the CLI configuration does not automatically apply to Node.js API usage.

### Dependencies

All of these packages resolve through npm according to `editor/package-lock.json`.

| Package | Pin | Licence recorded |
|---|---|---|
| `remotion` | 4.0.549 | See Remotion licence |
| `@remotion/cli` | 4.0.549 | See Remotion licence |
| `react` | 19.3.1 | MIT |
| `react-dom` | 19.3.1 | MIT |
| `@remotion/eslint-config-flat` | 4.0.549 | MIT |
| `@types/react` | 19.3.0 | MIT |
| `@types/web` | 0.0.166 | Apache-2.0 |
| `eslint` | 10.15.0 | MIT |
| `prettier` | 3.8.1 | MIT |
| `typescript` | 5.9.3 | Apache-2.0 |

`editor/package.json:6–33`, `editor/package-lock.json:1223,1399,2238,2248,3184,4367,4435,4444,4490,4905`.

Node must satisfy `^20.19.0 || ^22.13.0 || >=24`. The project is private and marked `UNLICENSED`. The README mentions that some entities require a Remotion company licence at lines 52–54.

The npm scripts are `dev`, `build`, `upgrade` and `lint`. There is no render script or test script.

### The separate OpenCut fork

`opencut-editor/` is unrelated to the Remotion scaffold.

Its README identifies the upstream codebase as archived OpenCut Legacy. It describes a Next.js web application, an in-progress GPUI desktop application, and a Rust core for GPU compositing, effects, masks and WASM bindings. `opencut-editor/README.md:1–5,25–30`.

The fork is MIT-licensed. `opencut-editor/LICENSE:1–8` credits:

- Copyright 2025–2026 OpenCut.
- Copyright 2026 kinoedits for modifications to the kinoedits editor.

The top-level manifest pins Bun 1.2.18 and lists Next.js `^16.1.3`, OpenCut WASM `^0.2.10`, Better Auth `^1.4.15`, Turbo `^2.8.20` and TypeScript `^6.0.2`, among other development dependencies. `opencut-editor/package.json:1–49`.

The fork README does not give a detailed modification history. The surrounding project documents and site code establish the following changes and integrations:

- A static build is copied to `/editor`, with an accompanying licence file. `site/scripts/add-editor.sh:1–15`.
- The studio hands the rendered MP4 to the editor timeline and the clean cut to its media library through same-origin storage. It passes an empty captions array. `site/src/studio/app.ts:410–419`.
- The reverse editor-to-studio automatic editing flow is described as tested in `PLAN.md:8–10` and `EDITOR-PLAN.md:27–28`.
- `EDITOR-PLAN.md:19–32,56–64` describes embedding a vendored engine and adding asset/meme matching. These are planning statements, with conflicting references to the chosen integration approach.

The top-level documentation does not establish completion of every planned modification. No deep review of the fork's application implementation was performed.

## 8. The media

### 8.1 Six probed files

All six report H.264 video at 30 fps and AAC audio. Bitrates are the overall container bitrates reported by `ffprobe`, rounded here to three decimal places.

| File | Resolution | Duration | Codecs | Bitrate |
|---|---:|---:|---|---:|
| `raw/372BF319-684A-43E1-9BF1-0E99DE9A123E.MP4` | 1080×1920 | 98.133 s | H.264, AAC | 12.716 Mb/s |
| `reference/explainer.mp4` | 720×1280 | 27.520 s | H.264, AAC | 0.615 Mb/s |
| `Edited-video/longform-ai-job-full.mp4` | 1920×1080 | 436.400 s | H.264, AAC | 8.804 Mb/s |
| `Edited-video/Smarter-AI-3D.mp4` | 1080×1920 | 97.367 s | H.264, AAC, mov_text | 10.447 Mb/s |
| `Edited-video/styles/reel-a-layercut.mp4` | 1080×1920 | 32.000 s | H.264, AAC | 11.392 Mb/s |
| `Edited-video/Compare/Compare.mp4` | 1920×1200 | 97.367 s | H.264, AAC | 5.633 Mb/s |

These probes establish container properties. I did not watch or listen to the files.

### 8.2 Source and reference directories

`raw/` contains the one MP4 listed above and `.DS_Store`.

`reference/` contains fifteen videos.

| Filename | Documented association |
|---|---|
| `In October 2026, a cyberattack hit hundreds of supermarkets in France and across Europe and push.mp4` | Explainer reference |
| `Video-22820.mp4` | Explainer reference |
| `Video-34723.mp4` | Explainer reference |
| `Video-45580.mp4` | Yellow cutaway |
| `Video-72939.mp4` | Source/program monitors |
| `Video-79248.mp4` | Minimal |
| `aurora.mp4` | No direct current module identified |
| `billboard.mp4` | Billboard |
| `eclipse.mp4` | Marquee |
| `explainer.mp4` | Explainer |
| `layercut.mp4` | Layercut |
| `retro.mp4` | Retro |
| `spiral.mp4` | No current `spiral` module |
| `vox-collage.mp4` | Collage |
| `wine.mp4` | Wine |

Associations come from `skills.md:59–74` and the opening comments of the style modules.

### 8.3 Finished-video directory

`Edited-video/` contains **75 MP4 files** including subdirectories. There are 46 at the top level, 14 under `styles/` and 15 under `Compare/`.

#### Named style and reference exports

| Files | Association |
|---|---|
| `v1-explainer.mp4` | Explainer split |
| `v2-cinematic.mp4` | Gold cinematic |
| `v3-3d.mp4` | Three-dimensional backdrop |
| `v4-editorial.mp4` | Editorial |
| `v5-retro.mp4` | Retro |
| `v7-collage.mp4` | Paper collage |
| `v8-data.mp4` | Data story |
| `ref-billboard.mp4` | Lime billboard |
| `ref-eclipse.mp4` | Neon marquee |
| `ref-layercut.mp4` | Chrome layercut |
| `ref-minimal.mp4` | Minimal |
| `ref-monitors.mp4` | Source/program |
| `ref-wine.mp4` | Wine glass |
| `ref-yellow.mp4` | Yellow cutaway |
| `reel-kino-minimal.mp4` | Minimal by filename |

`site/scripts/make-media.sh:27–40` explicitly maps the first fourteen files to site style identifiers.

`skills.md:50–51` describes a rejected phone-UI style. There is no `v6` export in this listing.

#### Other finished edits and previews

| Files | Identification supported by names or documentation |
|---|---|
| `Reference-Explainer.mp4` | Explainer |
| `Reference-Retro.mp4` | Retro |
| `Reference-Spiral.mp4` | Spiral-labelled experiment |
| `Reference-Split.mp4` | Split-labelled experiment |
| `Reference-Trio.mp4` | Trio-labelled experiment |
| `Smarter-AI-3D.mp4` | 3D-labelled edit with embedded subtitle stream |
| `Smarter-AI.mp4` | AI topic, exact style unconfirmed |
| `longform-ai-job-full.mp4` | Long-form “Will AI Take Your Job in 2026?” example |
| `longform-ai-job-mix-sample.mp4` | Long-form mix sample |
| `take2-ai-more-time.mp4` | AI topic, exact style unconfirmed |
| `take2-explainer.mp4`, `take2-explainer-preview.mp4` | Explainer master and preview |
| `take2-reference-style.mp4`, `take2-reference-style-preview.mp4` | Proof-insert explainer master and preview |
| `var-test-huberman.mp4`, `var-test-iman.mp4`, `var-test-mkbhd.mp4` | Variation tests, exact variants unconfirmed |

`skills-longform.md:12–22` identifies the long-form example. `.claude/skills/reel-proof-explainer/SKILL.md:8–10` associates the take-two reference edit with a separate `work/take2-ref/build.py`, which is absent from this checkout.

#### Creator test exports

`site/src/config.ts:45–63` supplies the style labels for all fourteen test files, describing them as local test media.

| File | Style |
|---|---|
| `test-aliabdaal.mp4` | Explainer split |
| `test-casey.mp4` | Paper collage |
| `test-doac.mp4` | Wine glass |
| `test-hormozi.mp4` | Retro poster |
| `test-huberman.mp4` | Minimal |
| `test-iman.mp4` | Source/program |
| `test-kamath.mp4` | Gold cinematic |
| `test-mkbhd.mp4` | Data story |
| `test-mrbeast.mp4` | Lime billboard |
| `test-ranveer.mp4` | Chrome layer |
| `test-sandeep.mp4` | Editorial |
| `test-shamani.mp4` | Neon marquee |
| `test-tanmay.mp4` | 3D backdrop |
| `test-warikoo.mp4` | Yellow cutaway |

#### `Edited-video/styles/`

One `reel-a-STYLE.mp4` exists for each of:

```text
billboard   cinematic   collage   data       editorial
explainer   layercut    marquee   minimal    monitors
retro       threed      wine      yellow
```

#### `Edited-video/Compare/`

The comparison directory contains:

```text
01-Data-Story.mp4          08-Wine-Glass.mp4
02-Editorial-Type.mp4      09-Lime-Billboard.mp4
03-Cinematic-Minimal.mp4   10-Neon-Marquee.mp4
04-Explainer-Split.mp4     11-Chrome-Layercut.mp4
05-Paper-Collage.mp4       12-Cinematic-Gold.mp4
06-Yellow-Cutaway.mp4      13-3D-Backdrop.mp4
07-Retro-Poster.mp4        14-Source-Program.mp4
Compare.mp4
```

Additional files are `All-Styles.html`, `All-Styles.jpg`, `English.srt`, `Preview.jpg` and `frames/1.jpg` through `frames/14.jpg`.

The HTML lists the fourteen source files at `Edited-video/Compare/All-Styles.html:24`.

Other top-level sidecars are:

- `Reference-Explainer.srt`
- `Smarter-AI-3D.srt`
- `Smarter-AI.srt`
- `longform-ai-job-full.srt`
- `Reference-Comparison.jpg`
- `Reference-Matches.jpg`
- `Reference-Trio.jpg`
- `.DS_Store`

The existence of a named export does not establish that the present automatic pipeline produced it. The `work/` and generated HyperFrames projects needed to establish that provenance are absent.

## 9. What is prototype and what is solid

The classifications below describe implementation and verification evidence. They do not assess visual style.

| Part | Evidence of implementation | Limits of evidence | Studio disposition |
|---|---|---|---|
| FFmpeg jump cutting | Complete input-to-output implementation, EDL, frame snapping, hard and dissolved cuts, duplicate verified identical. | No automated timing fixtures, one input per dissolved segment, limited error checking. | **Call initially**, consolidate duplicate, add integration tests. |
| Reframing | Complete portrait conversion with saved crop position. | Motion heuristic, static crop, no scene or face tracking. | **Replace detection**, retain FFmpeg conversion logic. |
| Transcription | Full-file cues, overlapping word windows, CPU retry, volume retry and problem report. | No confidence, language routing or coverage gate in wrapper. | **Call behind a transcription interface**. |
| Romanization | Dictionary and fallback rules, machine-readable fixtures, explicit exit threshold. | Same-speech training and evaluation material. | **Call or port with fixtures**. |
| Meaning analysis | Pure Python function, structured versioned beats, shared between local and browser paths. | Fixed vocabulary and linguistic heuristics, no independent evaluation suite. | **Reuse as an initial planner**, preserve its output contract. |
| Long-form planning | Structured JSON, conflict checks, explicit event scheduler and repair loop. | Silent event deletion, some row types manual-only and no regression fixtures. | **Reuse the planning boundary**, add schema and decision reporting. |
| Long-form rendering | Concrete HTML builder for seven event types and nine row types. Existing output example. | HyperFrames-specific, estimated typography, no native Remotion implementation. | **Port the renderer** if Studio standardizes on Remotion. |
| Reel styles | Fourteen functioning source modules and corresponding named media examples. | Logic coupled to generated DOM, GSAP, asset paths and cross-module helpers. | **Port or retain through a HyperFrames worker**. |
| Subject cutout | Automated external command and alpha-based position measurement. | External model unspecified, no automatic matte validation or repair. | **Replace or explicitly manage as a separate service**. |
| Icon library | SVG source, aliases, geometry checks and sheet generation. | Small built-in fallback library duplicated in long form. | **Port SVG data and geometry tests**. |
| Review | Explicit pass/fail thresholds and exit status. | Technical metadata checks only, manual visual inspection expected. | **Call initially**, extend with content checks. |
| Browser editing | Working code for Pyodide, browser transcription, audio processing, preview and export. | Different timing, effects, face detection and rendering paths, eight disabled styles. | **Treat as a separate implementation**, share intermediate data. |
| Remotion project | Registered composition and dependency configuration. | Blank component, no editing implementation. | **Build the integration in Studio**. |
| OpenCut | Licensed fork and documented two-way media handoff. | The reviewed boundary transfers a rendered file and clean clip, with empty captions. | **Optional timeline frontend**, separate from the engine. |

### 9.1 Duplicated and unused logic

Concrete examples include:

- `tools/jumpcut.py` and `kit/scripts/jumpcut.py` are identical.
- `autoplan.py:90–113` and `reframe.py:24–41` separately implement motion-centroid estimation.
- `longform.py:27–56` contains an inline icon set and then merges `icons.py`.
- `build_reel.py:23–33` and `webapi.py:25–39` separately enumerate and load styles.
- `autoplan.py:26` defines `PANEL_SIDE_EVENTS` without another use.
- `reelkit.py:182–186` defines `group_at`, with no caller found in the inspected styles.
- `styles/collage.py:73–98` defines an unused `torn` helper alongside the subsequent point/SVG implementation.
- `styles/cinematic.py:413–415` contains a conditional whose body is only `pass`.
- The `--channel` value reaches `Ctx.channel`, but no inspected reel style consumes it.
- The unconditional cinematic selection makes the following minimal rule unreachable while cinematic is installed. `build_reel.py:44–45`.

I found no explicit `TODO` or `FIXME` markers in the inspected kit Python or `site/src/studio/` TypeScript files. The limitations above are observable in the implementation itself.

### 9.2 Browser engine versus CLI engine

The browser does reuse substantial Python source. `site/scripts/sync-studio.sh:15–34` packages eight shared Python modules and all styles into `engine.zip`, with font assets and empty sound placeholders. `site/src/studio/engine.ts:4–45` loads the archive into Pyodide and invokes `webapi.py`.

The rest of the browser pipeline is independently implemented.

| Browser file | Lines | Responsibility and divergence |
|---|---:|---|
| `app.ts` | 498 | Orchestration, project state, worker invocation, preview, export and editor handoff. |
| `audio.ts` | 209 | Web Audio silence cuts, approximately −14 LUFS leveling, 6 ms join fades and synthesized effects. |
| `clip.ts` | 170 | MediaPipe detection, motion fallback, crop and AVC/AAC source generation. |
| `director.worker.ts` | 69 | Optional WebGPU sentence-kind and keyword suggestions. |
| `engine.ts` | 45 | Calls the shared Python through Pyodide. |
| `page.ts` | 49 | Rewrites generated HTML and adds timeline/media synchronization. |
| `render.ts` | 122 | Canvas and WebCodecs output using Mediabunny. |
| `store.ts` | 84 | IndexedDB project and blob storage. |
| `track.ts` | 12 | Analytics events sent to `/api/e`, respecting browser privacy preferences. |
| `whisper.worker.ts` | 105 | Transformers.js speech recognition. |

Significant differences:

- Browser speech detection and audio joins do not reproduce the CLI's FFmpeg crossfades. `audio.ts:21–56,74–141`.
- Browser face detection samples twelve frames, ranks detections by confidence and takes median coordinates with at least three detections. `clip.ts:73–132`.
- Browser transcription uses 30-second chunks, five-second stride, word timestamps and repetition penalty 1.1. Its generated transcript has `cues: []`. `whisper.worker.ts:84–101`, `app.ts:232`.
- The optional director produces validated suggestions. `meaning.py:305–332`, `director.worker.ts:45–60`.
- Browser styles requiring a matte are disabled. An automatic selection requiring one becomes `minimal`. `app.ts:254–258,296`.
- Browser sound cues are removed from HTML and synthesized using Web Audio, including a fixed-seed noise generator. `page.ts:33–48`, `audio.ts:153–209`.
- Browser export seeks the GSAP timeline once per frame, draws the source onto Canvas, clones the graphic DOM, converts secondary video frames to JPEG images, rasterizes an SVG `foreignObject` and encodes AVC/AAC through Mediabunny. `render.ts:74–121`.
- `webapi.py:80–85` discards remaining errors returned by long-form plan settlement.

The browser and CLI share layout-generation code. They do not implement an equivalent end-to-end rendering pipeline.

## 10. What production use would have to add

These are concrete gaps affecting unattended jobs on footage outside the demonstrated examples.

### 10.1 Job isolation and execution

1. **Validated job identifiers and separate workspaces.** Explicit `--name` values are used directly in paths. The same job name shares logs, project assets and outputs. `kit/kino:196–205,224–234`.

2. **Content-based input and asset identity.** The builders reuse copied video files based on file size, and cutouts based on modification time. Equal-sized replacements can leave stale project media. `reelkit.py:295–306`, `longform.py:1143–1146`, `kino:119–124`.

3. **Per-stage manifests and resumability.** Current reuse checks primarily establish file existence. They do not establish that an existing cut, transcript, framing selection and plan belong to the requested source and settings. `kino:104–110,208–225`.

4. **Execution limits and cancellation.** Subprocess calls have no timeouts, job cancellation, resource budgets or progress protocol. A long dissolve graph opens one input per segment. `kino:49–71`, `jumpcut.py:113–143`.

5. **Atomic publication of completed artifacts.** Rendering writes directly to the final output path before review. Failed deliveries remain alongside successful outputs. `kino:140–146,231–238`.

### 10.2 Input normalization and editing

6. **Input validation before processing.** Validate usable audio/video streams, rotation metadata, variable frame rate, pixel aspect ratio, supported codecs, HDR/colour conversion, duration, start/length bounds and available disk space. `reframe.py:17–21`, `jumpcut.py:26–36`, `longform.py:1037–1042`.

7. **An explicit empty-cut outcome.** The cutter can generate an empty segment list after silence detection or manual deletions. It has no dedicated no-speech guard before constructing its FFmpeg graph. `jumpcut.py:72–113,150–161`.

8. **A scalable cut implementation.** Bound the number of simultaneous inputs, validate dissolve duration against adjacent segments, and verify rendered timestamps against the EDL. `jumpcut.py:86–101,113–147`.

9. **Speaker-aware framing.** The CLI needs actual face/person detection, handling for stationary speakers, multiple speakers, changing shots and uncertain detections. Its current single motion centroid cannot express these cases. `reframe.py:24–41`, `autoplan.py:90–117`.

10. **Matte inspection and fallback.** Check alpha presence, subject coverage, temporal stability and alignment. The current code proceeds from a successful external command to project generation without examining matte quality. `kino:119–134`. The repository's separate `.claude/skills/subject-cutout/SKILL.md:10–26` describes manual inspection and repair.

### 10.3 Speech, language and editorial decisions

11. **Language and model controls at the job boundary.** The public wrapper cannot select English or a model per job. `kino:155–173,215–217`, `transcribe.py:106–107`.

12. **Transcript coverage and confidence checks.** Handle missing timed words, cue-only intervals, unresolved `problems`, repeated tokens and suspiciously sparse speech before generating graphics. The current downstream grouping does not reconstruct speech from cue text alone. `transcribe.py:136–156`, `meaning.py:234–302`.

13. **A subtitle-generation stage.** The automatic CLI produces transcript JSON and text, then burned-in graphics. Existing SRT sidecars indicate a separate workflow. `transcribe.py:156–183`, `skills-longform.md:124–128`.

14. **A validated and versioned edit schema.** Add field types, finite and nonnegative times, event-end bounds, source identity, frame rate, schema version and formal error reporting. Current plan checking is handwritten, and some malformed values can reach arithmetic or indexing operations. `longform.py:192–353`.

15. **Traceable planning decisions.** Record which events were selected, suppressed or removed and why. `autoplan.settle` mutates the event list without returning the discarded decisions. `autoplan.py:408–422`.

16. **Independent evaluation footage.** Romanization needs held-out speakers and vocabulary. The semantic rules need labeled cases for negation, statistics, units, comparison direction and mixed languages. Existing Romanization ground truth comes from one speech. `roman_tests.json:2`, `roman.py:596–609`.

### 10.4 Rendering and delivery

17. **A renderer-independent reel representation.** Long form already has a structured plan. Reels go directly from context to HTML/CSS/JS strings. Studio would need timed layer, caption, camera, effect and asset objects to render these through Remotion. `build_reel.py:96–103`, `reelkit.py:4–30,238–279`.

18. **Removal of process-global inputs.** `threed.py` reads `sys.argv` for cutout paths and caches tracks by pathname. `meaning.HINTS` is mutable module state. `webapi.choose` does not reset it before choosing. These behaviours complicate multiple jobs in a persistent worker. `threed.py:184–206,245–257`, `meaning.py:305–308`, `webapi.py:42–53`.

19. **Font and layout verification.** Current fit functions use character counts and estimated average glyph widths. They do not measure rendered typography across arbitrary text, scripts and font fallbacks. `reelkit.py:58–62`, `longform.py:57–78,149–179`.

20. **A controlled dependency bundle.** Pin FFmpeg builds, Whisper binaries, model revisions, Node runtime, renderer/browser versions and the cutout implementation. Supply local copies of required renderer scripts or a documented cache. `install.sh:44–65`, `kino:74–85`, `reelkit.py:256`, `threed.py:678`.

21. **Asset provenance records.** Establish the original source and redistribution terms for each sound, font, model and engine component. The asset folder lacks per-effect credits and a kit-wide licence.

22. **Post-mix audio processing and verification.** The existing loudness filter runs before SFX are added. Add a final mix stage with bounded peaks, measured loudness, channel-layout handling and synchronization verification. `jumpcut.py:111–112`, `reelkit.py:243–249`, `review.py:40–53`.

23. **Automated render regression checks.** Add representative output fixtures for each style and long-form event type, expected frame timestamps, alpha checks, caption bounds, missing graphics and blank-frame detection. The present frame sheet is intended for a person to inspect. `review.py:54–62`.

24. **Structured delivery status.** Return machine-readable stage results, warnings, measurements and artifact identifiers. The existing contract depends on stdout strings, log filtering and process exit codes. `kino:49–71,144–146,235–238`.

25. **A publishing boundary.** None of the reviewed engine paths invokes a publishing API. Studio would need to accept only approved output artifacts, retain the associated metadata and captions, and connect its existing publishing workflow.

### Integration decision summary

| Call initially | Port into Studio | Rebuild or supply |
|---|---|---|
| `jumpcut.py` | EDL and transcript contracts | Job orchestration and isolation |
| `transcribe.py` | Romanization with its fixtures | Speaker detection and tracking |
| `meaning.py` | Semantic beat schema | Managed cutout processing |
| `autoplan.py` | Long-form event and panel schema | Remotion composition implementation |
| `longform.py check` | SVG icon library | Renderer-independent reel plan |
| `review.py` | Style selection and timing rules | Automated visual and audio acceptance |
| Existing HyperFrames renderer where required | CSS/SVG/GSAP style behaviour into Remotion equivalents | Provenance, subtitle delivery and publishing integration |

The most immediately reusable boundary is the sequence **prepared media → transcript → semantic beats → long-form plan**. The principal rendering migration is the fourteen reel modules and the long-form HTML builder. The existing `editor/` composition contributes no video-editing implementation to that migration.