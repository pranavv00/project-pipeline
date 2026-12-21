---
name: edit-video
description: "Use first when someone asks to edit, cut, caption or style a clip they filmed, asks which look or trend to use, or says make this a reel. Picks one look and the craft skills to read, then gives the Studio command."
---

# Edit a filmed clip

Each skill says what is **automatic** (the command does it) and what is **manual** (you do it before or after). Never tell the operator that Studio did a manual step.

## 1. Check the clip

- It must be a local file, filmed by the operator or fully owned by them. `--own` is their declaration, so ask before you pass it for them.
- One person talking to camera, face in frame, clear voice. Studio has no look for footage without speech.
- Long recording? Read `craft-hooks` first and choose the moment, or let `--length` choose it.

## 2. Pick one look

Take the first row that is true.

| The speech is                                        | Look        | Skill            |
| ---------------------------------------------------- | ----------- | ---------------- |
| Built on two or more real figures                    | `data`      | `look-data`      |
| Teaching a process, cause and effect, steps          | `explainer` | `look-explainer` |
| A rant, hot take, or hard yes and no                 | `kinetic`   | `look-kinetic`   |
| A question about people, dating, work chat, feelings | `chat`      | `look-chat`      |
| A confession, a memory, a mistake, behind the scenes | `tape`      | `look-tape`      |
| One list, a tip with a tick list, a this-or-that     | `marker`    | `look-marker`    |
| Reflective or quotable, several questions            | `editorial` | `look-editorial` |
| A place, an event, history, a story with objects     | `collage`   | `look-collage`   |
| A cheerful creator update or announcement            | `yellow`    | `look-yellow`    |
| Calm advice, or nothing above fits                   | `minimal`   | `look-minimal`   |

Want the wildest one? `kinetic`, then `tape`. Asked for a trend by name? Read `craft-viral-formats`.

## 3. Run it

```bash
pnpm studio edit --brand <slug> --clip <file> --own --look kinetic
```

- Leave out `--look` and Studio reads the speech and chooses. The summary prints the choice and why.
- `--topic "<text>"` sets the inbox name. `--language hinglish|hi|en` defaults to `hinglish`.
- `--length <seconds>` takes whole seconds from 5 to 600 and keeps the best stretch.

## 4. Finish

Read `craft-final-qa` and look at the finished file before you say it is done. If a word is wrong, use the correction steps in `craft-captions`.

## Automatic in every look

Silence cuts, face-aware 9:16 framing, Roman captions, 2 to 4 key words, two camera sizes, effects tied to picture changes, loudness, and the plan and render checks.

## Never automatic

Music, b-roll, screenshots, two-person layouts, speaker cutout, 16:9 and chapters.
