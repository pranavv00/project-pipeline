# Podcasts

Studio can take one wide recording of two people talking and cut it so the picture shows whoever is speaking.

## In the app

Open **Podcast**, choose the recording, tick that it is yours and press **Edit it**. Studio copies the file into `.studio/podcasts`, so keep the page open until the copy reaches 100%. If the copy is interrupted, choose the same file and it carries on. After that you can leave: the edit runs by itself.

The finished edit plays on the page. The strip under it shows who is on screen when, and pressing a shot plays from there. **Download** saves the film. Removing a podcast deletes Studio's copy and the edit, never your own file.

Set `STUDIO_PODCAST_DIR` to keep the copies somewhere else. The screen works in the desktop app on a Mac and when Studio runs from its source folder. The hosted Studio does not have the editor, and says so.

## From the command line

```bash
pnpm studio podcast --clip talk.mp4 --own
```

The edit is written beside the recording as `talk-edit.mp4`. Use `--out <file.mp4>` to put it elsewhere. Studio never writes over an existing file. `--own` is your declaration that you recorded this or own every right in it.

## What to record

- One camera that does not move, with both faces in view for the whole recording.
- 4K is better than 1080p. The close pictures are cut out of the wide one, so a 1080p recording gives softer close-ups.
- Between 10 seconds and 3 hours, with sound.

Studio stops and says why if it cannot see two faces that stay in place, or cannot tell which voice belongs to which face.

## What happens

1. **Seeing.** Studio finds the two faces in 60 frames spread over the recording.
2. **Listening.** It separates the two voices and marks who speaks when.
3. **Matching.** It watches both mouths. Each voice goes to the mouth that moves while that voice talks.
4. **Cutting.** It plans the shots for the whole recording at once. The edit opens on both people, and a change comes just before the next person's first word. No shot is shorter than two seconds, so a "yeah" from the listener does not flip the picture. When both talk at once it shows both. A long speech gets a short look at the listener.
5. **Rendering.** The result is 1920×1080 at 30 frames a second, with the sound evened out to the level the rest of Studio uses.

Everything runs on your computer. The first run downloads three open models, about 36 MB in all, checks each against its known digest and keeps them in `~/.cache/studio/podcast`. Set `PODCAST_MODELS` to use another folder.

## Not there yet

The edit does not go through review or publishing. More than two people, several cameras, a separate sound file and vertical clips are not supported.
