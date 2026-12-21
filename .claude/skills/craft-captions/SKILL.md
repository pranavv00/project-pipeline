---
name: craft-captions
description: "Use when captions are wrong, too fast, badly split or badly spelled, when working with Hinglish or Hindi speech in Roman letters, or when correcting a held transcript."
---

# Captions and Hinglish

## Automatic

- Words come from local transcription, with a time for each word. Hindi is written in Roman letters.
- Each group stays at least 500 ms and never needs more than 21 characters a second.
- Word and character limits come from the look. 2 to 4 key words get emphasis in the whole clip.
- The last caption holds until the last word ends.
- Captions move away from the face box and stay clear of app buttons.

## Hinglish rules

- Write what was said. Do not translate, and do not tidy the grammar.
- English words stay in English spelling: "phone", "system", "percent".
- One spelling for each word in the whole video. Studio uses "nahi", "hai", "hoon".
- Do not split a noun from its postposition: "editing mein", not "editing / mein".
- Keep fillers that carry the tone ("na", "zara"). Remove a real stumble by cutting the clip, not the text.

## Manual: correct a wrong word

This works only while the video is held in `needs_human`.

```bash
pnpm studio edit --video <id> --words
pnpm studio edit --video <id> --correct <file>
```

The first command prints a number, a tab and the word on each line. Write a file with one word on each line, without the numbers. Keep the same number of lines, in the same order. Change text only: times belong to the voice.

## Manual: proofread

Check names, brands, figures and negatives first. "nahi" lost from a sentence reverses it.
