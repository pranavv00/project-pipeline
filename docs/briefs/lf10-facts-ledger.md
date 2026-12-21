Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

Design section 10. Starts after lf1 is on `main` (it adds the `quotes` and `passages` schemas).

## Read

`packages/core/src/script.ts`, `packages/agents/src/roles/write-script.ts` (research tools, `numbersIn`), `agents/src/roles/plan-scenes.ts` (`checkPlan`: figures on screen must be claim figures), `agents/src/roles/review-video.ts`, `packages/workflows/src/review/checks.ts`. Then https://arxiv.org/abs/2406.19276 (VeriScore) and https://arxiv.org/abs/2403.18802 (SAFE). Look at `/Users/apple/Developer/studio-experiments/ai-documentary/facts.md` (read only) for what a ledger without URLs or passages looks like.

## Yours

New `packages/core/src/facts.ts` (`validateQuotes`, `onScreenFacts`: years, dates and numbers in any part's props must come from claims), `agents/src/roles/write-script.ts` (a chapter mode: write one chapter's lines given the outline entry; save passages with each source), new `agents/src/roles/check-claims.ts` (claim support per chapter, VeriScore style, yes or no with the supporting words), `agents/src/roles/review-video.ts` (per chapter: stills, claims and their passages, not whole pages), `packages/workflows/src/review/checks.ts`, and their tests. Not yours: `plan-scenes.ts` (lf11 calls `onScreenFacts` from it).

## Build

1. Passages: the writer saves the exact passage it relied on for each claim and quote, with an id, under its source.
2. Quotes: `validateQuotes` fails any quote whose words are not in its passage after normalising whitespace and quote marks, and any text in quotation marks in a line that is not one of the script's quotes.
3. `onScreenFacts(plan, script)`: every year, date and number in any part's props (using each part's schema to find them) must appear in a claim of the same chapter. This generalises `checkPlan`.
4. `check-claims`: one call per chapter with only the claims and their passages. Unsupported claims go back to that chapter's writer once, then the video is held naming the chapter and claims.
5. Reviewer per chapter.

## Tests

A quote one word off its passage fails; a paraphrase without quotation marks passes; a year on a title card that no claim gives fails naming the scene; `check-claims` with a recorded answer marks an unsupported claim and the chapter goes back once, then holds.

## Report, in addition to the usual

The token count of one `check-claims` call and one reviewer call for a recorded 90-second chapter, against today's reviewer call.
