Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

The proof the design promised: the example documentary's cold open and first two chapters ("The Dream of Reckoning" and "The Imitation Game"), remade through Studio, compared with the example. Starts when lf1 to lf11 are on `main`.

## Read

`docs/research/documentary-prompt-example.md`. The example's result, read only, run nothing there: `/Users/apple/Developer/studio-experiments/ai-documentary/` (`NOTES.md`, `facts.md`, `stills/`, `chapters/`, `out/`).

## Yours

`docs/reports/lf12-remake-proof.md`, new `scripts/compare-stills.ts` (side-by-side sheet of matching moments), and anything under `.studio/proofs/remake/`. No product code: a defect you find is reported with the scene and the stage that caused it, not fixed here.

## Do

1. `pnpm studio film` on the example's topic, limited to the cold open and chapters 1 and 2, with Kokoro if lf2 is on `main`.
2. Compare at matching moments (title card, a name card, the Turing machine, the typed question): look, motion, legibility, sound, and whether each line is shown literally.
3. Check every fact and quote in the remake against its passage by hand for ten of them.
4. Count tokens per role and the render time, against the example's (its NOTES.md and the Antigravity quota it used, if recorded).

## Report

What the remake does better and worse than the example, with stills; every defect with scene and stage; tokens and time; and the three changes that would most improve the next film.
