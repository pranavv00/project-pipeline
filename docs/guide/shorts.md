# Shorts from a long video

Studio can take one long recording of you talking, such as a class, a livestream, an interview or a podcast, and make several finished vertical shorts from it. The best comes first, and each says why it was picked.

## In the app

Open **Shorts** and choose a recording between one minute and three hours long. Say which language you speak, how many shorts you want (3, 5 or 10) and how long each may run (30, 60 or 90 seconds). Pick a look, or let Studio pick one for each short. Tick that the recording is yours and press **Make the shorts**. If the copy is interrupted, choose the same file and it carries on. Once the copy reaches 100% you can leave the page.

Shorts are made one at a time, best first. Each can be played and downloaded as soon as it is done. Under each you see its first words, where it sits in the recording, how long it runs and the reason it was picked. When it mentions a sensitive subject, the page says so. One that fails says why, and the rest go on.

To carry on with the ones that are missing, press **Try again**. With **Change the choices** you make new ones. Another language, length or look replaces the shorts you have, and asking for fewer removes the rest, so download what you want to keep first. When a new run fails, the earlier shorts stay on the list.

You may get fewer than you asked for. Studio leaves out a stretch that does not stand on its own, and one that says the same thing as a better one.

Studio keeps its copy in `.studio/shorts`. Set `STUDIO_SHORTS_DIR` to keep it somewhere else. The screen needs the same speech model as [Your clip](footage.md#in-the-app). The first time, it says what is missing and can download the model for you. Like Your clip, it works in the desktop app on a Mac and when Studio runs from its source folder.

## From the command line

```bash
pnpm studio shorts talk.mp4 --own --count 5 --length 60
```

`--own` is your declaration that you recorded this or own every right in it. The shorts go to a new folder beside the recording, `talk-shorts`, or to the folder you name with `--out`. Other flags are `--language hinglish|hi|en` (default `hinglish`) and `--look <name>`. If a run stops or a short fails, run the same command again. It keeps what was heard and every finished short.

## How a moment is chosen

1. **Listening.** The voice is copied out of the recording and transcribed on this machine in stretches that begin and end in a silence. Each stretch is saved as soon as it is heard.
2. **Choosing.** Every sentence is scored as an opening line with the same rules that find the hook of a clip: a direct question, a number, an unexpected claim and so on. A moment opens on such a line, stays within the length you chose, runs at least 15 seconds and ends on a finished sentence. A long pause or a change of subject inside it counts against it. Moments never overlap.
3. **Editing.** Each moment is cut out as a clip of its own and gets the same edit as [Your clip](footage.md): silences cut, framed on your face, captions, look, sounds and checks.

The score only puts the moments of one recording in order. It says nothing about how many people will watch.

The shorts belong to no brand and Studio never posts them. Everything runs on your computer, with no paid key.

## When a look does not fit

Every look checks that its captions stay up long enough to read, and fast speech fails that check in some looks. When Studio picks the look, it tries `minimal` and then `kinetic` before it gives up. When you picked the look, the short fails and says so. Try another look, or let Studio pick.

## Not there yet

- You cannot correct the words of one short, or move where it starts and ends.
- It expects one person in the picture. For two people in one wide shot, cut the recording with [Podcast](podcasts.md) first.
- The hosted Studio does not have it, and says so.
