Goal: test Studio the way its operator would, from the command line, and report what is broken, confusing or untrue. You did not write this code. Read `docs/BRIEF.md` and the "How to run" part of `PROGRESS.md`, then use the product. Do not read the source to learn how a command works before you try it; read source only to explain a failure you have already seen.

Run every command with an empty `DATABASE_URL` (for example `DATABASE_URL= pnpm -s studio help`) so it uses the embedded database in this folder. Publishing is dry-run; never set `PUBLISH_MODE`.

1. Run `pnpm studio help` and then every command it lists, in the order an operator would on a first day: research, inbox, approve, produce (about 90 seconds per video), review, review-demo, accounts, kill-switch on, status and off, autonomy, simulate with and without `--faults`, report. Try each with correct input, with missing or wrong arguments, with an unknown brand, with an id that does not exist, and twice in a row.
2. Try to get a video published without a passing review using only the commands: approve, release and reject in every order and state you can reach.
3. Open one produced MP4 with ffprobe and check its codec, size, duration and audio. Extract three frames with ffmpeg and look at them: is the text readable, inside the frame, and correct, including any Hindi?
4. Start the dashboard on port 3100 (`pnpm --filter @studio/dashboard dev -- -p 3100`, after stopping any CLI command, because the embedded database allows one process), fetch each of the six screens with curl, and check that what they show matches what the CLI showed. Stop the server when done.
5. Compare what you saw against what `PROGRESS.md` and `docs/BRIEF.md` claim. List every claim that is not true today.

Write `docs/audits/operator-test.md`: a table of every command tried, the exact input, what it printed (shortened) and pass or fail; then the defects in order of severity with exact steps to reproduce; then the untrue claims; then what you could not test. Do not fix anything and do not change any other file.
