# Footage mode

Footage mode edits a clip you filmed of yourself into a finished reel. It cuts the silences, writes Hinglish captions in Roman letters, finds the hook, picks a look, adds small sounds, and checks the result against the craft rules of your kinoedits project. The finished reel then goes through the same review, schedule and publishing as a video Studio writes itself.

This page is for you and for anyone building on it. The contracts are in `packages/core/src/footage.ts`. The section "What is not built yet" at the end says what you cannot do.

## The decisions behind it

- **One renderer.** Studio renders with Remotion. The kinoedits looks are rebuilt as Remotion components, with text measured, fonts bundled and nothing fetched while rendering. The Python engine in kinoedits is the reference for how things should behave; Studio never calls it.
- **One plan.** Everything decided about an edit is in one versioned, validated `EditPlan`: what is kept, what is said and when, what each sentence means, the hook, the look, the captions, the camera and the sounds. Rendering reads the plan and decides nothing.
- **The same gates.** A filmed video is a row in the same 12-state machine, changed only through `applyVideoEvent`, packaged, reviewed by the independent reviewer, scheduled and published like any other. No footage path goes around the review.
- **Your footage only.** A clip comes from a local file that you declare is yours. The declaration is stored with the video. Nothing is fetched from a URL.
- **Ten looks.** `minimal`, `editorial`, `data`, `explainer`, `yellow`, `collage`, `kinetic`, `tape`, `chat` and `marker` need no cutout of you from the background. The eight that do need one wait.
- **No sound or model without a known source.** Sound effects are synthesised in code, like the music. Fonts are under the Open Font License. The speech model is pinned by its file digest.
- **Hinglish is first class.** Captions are in Roman letters with the kinoedits spelling rules ("nahi", "hai", "hoon"), and its 2,134 test cases run as tests.
- **Craft rules are code.** Hook, pacing, captions, sound and quality rules fail a video with a reason. They are not notes for an agent to remember.

## In the app

### Set it up once

The editor listens on your own computer, so it needs a speech model and two free programs. In the desktop app only the model is missing. When one is missing, **Your clip** shows what it is instead of the editor, and becomes the editor by itself once everything is there.

- **Speech model.** One file of 1.6 GB, downloaded once with **Download it**. Your recordings are never uploaded. **Stop** keeps what has arrived, and **Carry on** gets the rest, also after a lost connection or a restart. Studio checks that the disk has room first. The file must match the SHA-256 in `packages/media/src/transcribe/model.ts` before it takes its place in `.studio/models`.
- **FFmpeg and whisper.cpp.** The desktop app brings both. Otherwise the screen names the one that is missing and the line to paste in Terminal: `brew install ffmpeg` or `brew install whisper-cpp` on a Mac.

A model you already have is found in `.studio/models`, in `~/.cache/whisper.cpp` or at `WHISPER_MODEL`. Each page view only looks at names and sizes. The digest is checked after a download and before every edit. `STUDIO_MODEL_DIR` moves the folder for the download, and `STUDIO_MODEL_URL` gets the same file from another address, such as a copy on your network.

### Make a reel

Open **Your clip** and choose a clip of you talking to the camera, filmed upright, between 3 seconds and 10 minutes long. Say which language you speak, pick a look or let Studio pick from what you say, tick that the clip is yours and press **Edit it**. Once the copy reaches 100% you can leave the page. Choose the language you really speak. Listening for Hindi and English, Studio can hear an English-only clip as one nonsense word again and again; it then stops and asks you to choose the language.

The finished reel plays on the page. **Download** saves it. **Try another look** edits the same clip again and replaces the reel, so download the first one if you want both.

A reel made here belongs to no brand and Studio never posts it. It is cut, drawn and checked like any filmed video, but the independent reviewer does not see it, because you do. When you mention a sensitive subject, the page says so. To send a clip through review and publishing for a brand, use the command below.

Studio keeps its copy in `.studio/clips`. Set `STUDIO_CLIP_DIR` to keep it somewhere else. Like the podcast editor, it works in the desktop app on a Mac and when Studio runs from its source folder. The desktop app keeps `.studio` in its own data folder, `~/Library/Application Support/Studio`.

### Fix a word it misheard

**Fix the words** opens everything you say as lines, each with its time. Press a line to play the film from there. Press a word to change it. A word marked **?** was hard to hear, and **words to check** takes you from one to the next. A mark is a hint, not proof: Studio can also be sure of a wrong name. A word in italics was so unclear that the captions leave it out. Write it, or press **Show** beside it when it was heard right.

Each field is one word, because each word keeps its own time. A space moves to the next word, Enter plays the line, and Escape puts a word back. Two words that were heard for one cannot be joined, and one cannot be split. Join it with a hyphen instead. Text typed in Devanagari is shown in Roman letters, as in `pnpm studio edit --correct`.

**Remake with these words** cuts and draws the reel again without listening again. It also keeps the look Studio picked, while your words still suit it. Drawing takes most of the time, so expect to wait nearly as long as for the first edit. The new words reach the captions, the numbers and headlines on screen, and the note about a sensitive subject. If a new word is much longer than the one it replaces, the caption can become too fast to read and the plan check refuses it. Your corrections stay, so write it shorter or try another look. The film you had is kept until the new one is finished. When a remake fails, you get it back with the reason. While it lacks words you fixed, it says so and offers **Make it again**.

Corrections survive **Try another look** and a remake that fails. Each language keeps its own. What you have typed but not sent stays in the tab through a reload or a visit to another screen. Tick **Always write it this way** to have Studio write that name right in later clips. To forget it, write the word another way in a later clip and leave the box empty.

A clip edited before Studio kept its words needs one more edit first.

The words are in the clip's folder: `words/<language>.json` holds what was heard, and `words/<language>.fixed.json` holds your text. Remembered names are in `spellings.json` beside the clips.

## From the command line, for a brand

```bash
pnpm studio edit --brand <slug> --clip ~/Movies/IMG_0412.MOV --own
```

`--own` is your declaration that you filmed the clip or own every right in it. Without it the command refuses the clip. It also refuses a clip that another brand already has, unless that brand’s video ended before any post was booked, and it refuses to run with `PUBLISH_MODE=live`. Optional flags: `--look minimal` to choose the look, `--topic "..."` for the name shown in the inbox, `--language hinglish|hi|en` (default `hinglish`), and `--length <seconds>` to cut a long clip down to its best stretch, opening on its strongest hook. The command runs every stage below and stops where any video stops: at a hold in your inbox, or at `reviewed` ready to schedule.

## The stages, in order

Each stage writes a versioned artifact. A rerun of a stage with the same input writes nothing new.

| Stage | What it does | Writes |
| --- | --- | --- |
| Intake | Checks the file is a local video with sound and speech, records your declaration and the file's SHA-256, and makes a normalised copy: constant 30 fps, H.264, SDR, 48 kHz. Phone rotation, variable frame rate and HDR are handled here. | `source_clip` |
| Cut | Finds silences and removes them, keeping a little air around speech. Every removed stretch says why (`silence`, `short_fragment`, `operator_drop`, `outside_window`). Joins are hard cuts with a short audio fade. The cut file is measured against the list. | `cut_list`, the cut file |
| Framing | Finds where you are in the picture and sets the crop for 9:16 (and 16:9 when asked), with the face box so captions and graphics can keep clear of your eyes and mouth. | `framing` |
| Transcript | Transcribes the cut on this machine with whisper.cpp, with a time for every word in both the clip and the edit, a confidence per word, and the stretches it could not hear. Hindi words get their Roman spelling. | `transcript`, `subtitles` (SRT and VTT) |
| Plan | Groups words into sentences and reads what each does (a question, a number, a list, a verdict), scores hook candidates, chooses the look, groups the captions, places cutaways, camera moves and sounds, and records why for each choice. | `edit_plan` |
| Plan check | Runs the craft rules over the plan. A failing rule stops the video before it renders. | `craft_check` |
| Render | Draws the plan with Remotion over the cut file, then mixes your voice with the effects and measures the loudness and peaks of the final mix. | `render`, `sound_mix` |
| Render check | Checks the file itself: format, constant frame rate, sound and picture the same length, no black or frozen stretches, joins where the plan put them. | `craft_check` |
| Package, review, schedule, publish | Exactly as for a generated video. | `package`, `thumbnail`, then the usual rows |

## How a filmed video moves through the 12 states

The state machine is unchanged. A filmed video uses the same states and events; what each state means is below.

| State | For a filmed video | Event that moves it on |
| --- | --- | --- |
| `candidate` | The row exists and intake has run. | `topic_approved`, applied at once by the operator who brought the clip |
| `approved` | Waiting for cut, framing and transcript. A sensitive word in the transcript holds it as `sensitive_topic` here, until you release it to `approved`. | `script_written`, once a transcript passes its coverage check |
| `scripted` | The transcript stands in for the script. Waiting for a plan. | `scenes_planned`, once the plan is valid and passes the plan check |
| `planned` | The plan stands in for the scene plan. Waiting for the render. | `render_completed` after the render check; `visual_check_failed` sends it back to `scripted` for a new plan |
| `rendered` to `measured` | As for any video. | As for any video |

What the reviewer is shown for a filmed video: one frame per sentence of the finished reel, the captions as shown, the text drawn on screen, the package, and in place of the source pages, the full transcript with a note that the words are your own speech, filmed by you. Its six checks apply like this:

- **Facts**: whether the captions, on-screen text, title and description say what you said and no more, and whether a claim you make needs a source the video does not have. A number on screen or in the package that you did not say fails in code before the reviewer sees it.
- **Originality**: the edit, its captions and its visuals. Your speech is your own.
- **Policy, brand fit, quality, sameness**: unchanged.

A send-back works as usual, with one difference. When the reviewer blames the words (the writer's checks), no stage can rewrite what you said, so the video is held for you with the reviewer's reason. You correct the transcript text (never its times) and release it.

## Where the code lives

| Package | Holds for footage mode | Why there |
| --- | --- | --- |
| `packages/core` | The contracts (`footage.ts`); the romaniser (`hinglish/`); caption grouping and subtitles (`captions/`); sentence meaning, hook, look choice and the plan builder (`meaning/`); the craft rules (`craft/`) | Pure, synchronous text logic with no I/O, used by the workflows, the renderer and the dashboard |
| `packages/media` | Intake and normalising, silence detection and cutting, framing (`footage/`); transcription (`transcribe/`); synthesised effects and the mixer (`sfx/`); measurements of a rendered file (`reel-qa/`) | Everything that runs FFmpeg or whisper.cpp |
| `packages/render` | The footage layer, caption layer, cutaway parts and the looks (`reel/`), using the shared icons (`remotion/icons/`) | Everything that draws |
| `packages/workflows` | The footage orchestration and its activities (`footage/`), and the routing that sends a filmed video to it | Same pattern as every stage: pure orchestration that takes its activities as an argument, idempotent activities, plain JSON between them, time from the runtime clock |
| `apps/cli` | `pnpm studio edit` | One file per command |

## What is not built yet

These remain:

- The eight looks that need you cut out from the background (`billboard`, `cinematic`, `layercut`, `marquee`, `monitors`, `retro`, `threed`, `wine`). They wait for a cutout step with a checked matte.
- 16:9 renders of a filmed video: the framing is computed for 16:9, but the ten looks are drawn for 9:16 only.
- Using the looks on videos Studio writes itself.
- Long-form editing of a 3 to 20 minute recording, with chapters and explanation panels.
- Proof inserts (article cards, highlighted quotes, real screenshots) and music under your voice.
- Correcting the words of a clip edited for a brand from the app: that is done from the command line. Clips made on Your clip are corrected there.
