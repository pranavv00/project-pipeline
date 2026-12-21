Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else.

Goal: `README.md` is Studio's owner's manual and `docs/guide/` its eight guide pages. They were written by running every command at one commit, and a day of merges has left them behind: problems they list are fixed, commands they do not mention exist, and some of what they say is now wrong. Bring them back in line with the code, by running the commands again, so the operator can trust what they read.

You are in a copy of the repo. Git does not work in your sandbox; do not try to commit. Change only `README.md`, the files under `docs/guide/`, and `docs/ROBUSTNESS.md`. Do not change code. If a command fails or a page describes something the code does not do, that is a finding: write it down exactly, do not paper over it.

## What changed since the manual was written

`PROGRESS.md` is current: read its status line, "Review findings" and the decisions table first. In short, all of these landed on 2026-12-21, as pull requests 45 to 57 and later:

- Operations: a second process on the embedded database is refused; dry-run notes live under `.studio/brain/`; `pnpm studio brand`, `alerts`, `schedule`, `results`, `collectors`, `demo-world`; alerts delivered by Telegram when configured; the worker starts each brand's day on a schedule.
- The send path and the gate: a YouTube video is uploaded private and made public at its slot after a last check (needs the wider YouTube grant); a live post needs a live review; reviews are append-only; the cover is pinned like the video; title tests are refused, cover tests allowed.
- The dashboard was rebuilt, and it needs `DASHBOARD_PASSPHRASE` unless it listens on a loopback address in dry run on the embedded database.
- Five video styles; the render-under-load failure is fixed by a patch to the pinned renderer.
- Research collectors exist and are off by default.
- Offline, the writer has no generic fallback script; `run-day` exits non-zero only when a step broke.
- Check `git log --oneline -40` and `docs/reports/` for anything landed after this brief was written, in particular the end-to-end work (`z1-demo-end-to-end`) and the publisher refactor (`q1-publisher-boundary`).

## Do

1. Run every command the manual documents, from a clean embedded database, and compare what it prints with what the manual says. Record the commit you ran against. Where a command renders video and takes many minutes, run it once.
2. Rewrite "State today": what truly works offline, what does not work yet, what is simulated, and what has never touched a real service. Counts (test files, tests, expected failures) come from your own run of `pnpm check`.
3. Rewrite "Known problems". Remove each one that is fixed, after confirming it by running the thing that used to fail. Keep and renumber what remains. Add every new problem you find.
4. Update "Every `pnpm` script" and "Every `pnpm studio` command" to match `package.json` and `pnpm studio --help`.
5. Update the guide pages the changes touch: `operating.md` (new commands, the exit code of `run-day`), `dashboard.md` (the new screens, signing in), `going-live.md` (the passphrase, the wider YouTube grant, key rotation, title tests refused, what an operator with an already connected account must do), `how-it-works.md` (the two-step YouTube publish, the review a live post needs), `brands.md` (adding a brand with `pnpm studio brand`, the five styles), `troubleshooting.md`, `data.md` (new tables), `development.md`.
6. Update `docs/ROBUSTNESS.md`: for each robustness requirement, the test that proves it today. Requirements whose known gap was fixed are no longer listed as gaps.

7. Three things the lead saw on 2026-12-21 and did not explain. Find out what each is, and list it under "Known problems" if it is a defect. After `pnpm studio run-day --brand demo --approve-held` ended with four videos at `measured`, `pnpm studio results --brand demo` printed "No confirmed posts." With `.env` pointing the object store at a MinIO that is not running, `DATABASE_URL= pnpm studio run-day ...` stops every video with "Voicing the script failed after retries." and no cause (a fix is in progress in `docs/briefs/e1-error-causes.md`; record what the command says when you run it). And `pnpm studio produce --help` fails with "Unknown option '--help'".

## Writing

Plain, exact sentences. Every command in a code block exactly as typed, with what it printed when you ran it. Mark anything you did not run as "not run for this guide". No sentence that says the product is ready, safe or complete; say what was checked.

## Report

What you ran and against which commit; each "Known problem" removed, kept or added and the evidence; every place the manual was wrong; every command that failed; what you did not run.
