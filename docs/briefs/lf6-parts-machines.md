Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

Design section 3. Starts after lf1 is on `main`. The point of these parts is that the animation is literally true: the machine computes, the perceptron learns, the search searches.

## Read

lf1's `packages/core/src/parts/`, `cues.ts`, and its parts in `packages/render/src/remotion/components/`; `render/src/remotion/motion.ts`; chapters 2 to 7 of `docs/research/documentary-prompt-example.md`.

Shared lists you may only add lines to, in the style already there: `packages/core/src/components.ts` (`COMPONENT_IDS`), `packages/core/src/parts/index.ts`, `packages/render/src/remotion/components/index.ts`, `packages/core/src/index.ts`, `packages/render/src/index.ts`, `packages/media/src/index.ts`, `packages/core/src/craft/registry.ts`, `apps/cli/src/commands/index.ts`, any `package.json`.

## Yours

New parts, each as `packages/core/src/parts/<id>.ts` and `packages/render/src/remotion/components/<id>.tsx`: `tape_machine`, `state_machine`, `gear_train`, `relay_bank`, `neuron`, `perceptron`, `layered_net`, `graph_search`. Their simulations in new `packages/core/src/sim/` (`turing.ts`, `perceptron.ts`, `astar.ts`, `network.ts`). Tests for all.

## Build

1. Simulations are pure functions of `(props, step)` in `core/src/sim/`, tested on their own: a Turing machine runs a rule table on a tape; a perceptron runs the update rule on a point set and fails to separate XOR; A* finds a shortest path on a grid with open and closed sets; a layered net runs a forward pass with given weights.
2. Each part maps frame to step (steps can follow anchors: "step" when the voice says a word), draws the state at that step as SVG, and emits a cue per step (`tape_step`, `relay_click`, `gear_turn`, `tick`).
3. Props schemas refuse inputs that cannot be shown well: a machine that does not halt within the scene, a grid too large to read, more than five layers.
4. Seeded variation and look-pack styling as section 3 describes.

## Tests

Simulation results checked against known answers (the busy beaver with two states writes four ones; XOR is not separated; A* path length on a fixed grid); each part renders a still at `busiestAt` in both aspects with no overflow (behind `pnpm test:render`); cues match steps.

## Report, in addition to the usual

A contact sheet of every new part in `engraving` and `neural_navy` if both are on `main`, looked at by you, and what you fixed after looking.
