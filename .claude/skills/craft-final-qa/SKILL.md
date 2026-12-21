---
name: craft-final-qa
description: "Use before calling any edited video done, before publishing, or when a Studio plan check or render check fails and the reason needs explaining."
---

# Final check

A passed check means the file is correct. It does not mean that the video is good. Look at it.

## Automatic

Studio stops the video when any of these fail.

- Format: 1080x1920, H.264, constant 30 fps, 48 kHz stereo.
- Sound and picture lengths within 34 ms. The voice in the reel within 34 ms of the cut.
- Loudness -14 LUFS, within 1. True peak -1 dBFS or lower.
- No black or frozen stretch over 400 ms.
- Every hook, pacing, caption and sound rule in the other craft skills.
- The last card holds to the last frame.

## Manual: look at frames

```bash
ffmpeg -v error -i <reel.mp4> -vf "fps=2,scale=240:-1,tile=6x5" -frames:v 1 <sheet.jpg>
```

- First frame: can you read the hook at this size?
- Each card: does it say what the voice says at that moment?
- Face: is any text over the eyes or mouth?
- Text: does any word touch an edge or leave its box?
- Last frame: is every animation finished?
- Names, figures and "nahi": compare them with the voice.

## Manual: watch it

1. Once with no sound. You must be able to follow it.
2. Once on a phone speaker. You must hear every word.
3. Once from the end back to the start, to see if it loops cleanly.

## If a check fails

Read the reason that Studio prints. `first_picture_change` or `picture_change_interval` often means very slow speech or one long sentence: cut the clip tighter. `key_word_count` means that too few words stand out: try another look, or a longer stretch. `caption_read_time` means that the speech is faster than a viewer can read: speak slower in that line, or cut it. Do not change a rule to make a video pass.

## Report

Say what you watched, what you only measured, and every flaw that remains, with its time.
