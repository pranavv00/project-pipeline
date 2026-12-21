Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

Design section 3. Starts after lf1 is on `main`.

## Read

lf1's `packages/core/src/parts/`, `cues.ts`, its parts in `packages/render/src/remotion/components/`, the existing `bar_chart` and `code_block` parts, and chapters 6 to 9 of `docs/research/documentary-prompt-example.md`.

Shared lists you may only add lines to, in the style already there: `packages/core/src/components.ts` (`COMPONENT_IDS`), `packages/core/src/parts/index.ts`, `packages/render/src/remotion/components/index.ts`, `packages/core/src/index.ts`, `packages/render/src/index.ts`, `packages/media/src/index.ts`, `packages/core/src/craft/registry.ts`, `apps/cli/src/commands/index.ts`, any `package.json`.

## Yours

New parts, each as `packages/core/src/parts/<id>.ts` and `packages/render/src/remotion/components/<id>.tsx`: `board`, `attention_arcs`, `token_stream`, `chat_window`, `bar_race`. Their rules in new `packages/core/src/sim/` files `board.ts` and `attention.ts`. Tests for all.

## Build

1. `board`: chess, checkers or Go. Plays a move list in order, one move per anchor or at an even rate, one move marked (Move 37). Moves are checked for legality in code (a Go stone on an empty point, captures removed; chess and checkers moves legal from the position). A cue per move (`stone_place`, `chess_move`, `checker_move`).
2. `attention_arcs`: words of a sentence, arcs between them whose weight sets thickness and glow, a query word that sweeps. Weights are given in props and must sum to 1 per query.
3. `token_stream`: next-word prediction, with candidate words and probabilities, the chosen word appended. Probabilities sum to at most 1.
4. `chat_window`: a drawn chat with our own text, typed in with `type_key` cues.
5. `bar_race`: values over years, bars reordering. Values come from claim figures (lf10 checks that).

## Tests

An illegal move is refused with the move named; attention weights that do not sum to 1 are refused; each part renders a still at `busiestAt` in both aspects with no overflow (behind `pnpm test:render`); cues match moves and tokens.

## Report, in addition to the usual

A contact sheet of every new part in two look packs, looked at by you, and what you fixed after looking.
