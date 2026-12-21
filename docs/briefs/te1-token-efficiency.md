Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

You cannot commit from your sandbox; leave changes uncommitted. Run only the tests you touch while iterating and the full `pnpm check` once at the end.

Goal: the operator wants the best output for the fewest tokens. Today every agent role in `packages/agents/src/roles/` runs on the strongest model (`DEFAULT_MODEL` in `packages/agents/src/runner/sdk-runner.ts`) with the same budget, whether it is writing a script or answering a yes-or-no fit question, and sends whatever it is given. Cut the tokens and cost per video, and prove with numbers that quality held.

This unit starts after the agent-provider layer (`docs/briefs/pv1-agent-providers.md`) is on `main`: it routes each role to a provider instance and model. Read that unit's report first.

## Yours

`packages/agents/src/roles/` (what each role sends, not what it asks for), `packages/agents/src/runner/` (budgets, caching, usage records), a new `packages/agents/evals/`, `apps/cli/src/commands/` (a `usage` command), and their tests. Change a role's instructions only to remove waste, never its meaning.

## Do

1. **Measure.** Record input, cached-input and output tokens and cost per role call in the existing agent-run records. Add `pnpm studio usage --brand <slug> [--day <date>]`: tokens and cost per role and per video. Run the recorded demo day and paste the table: this is the baseline.
2. **Send less.** For each role, list every field it receives and whether its instructions use it. Drop what is unused. Cap source and transcript text with a stated rule (keep the sentences the role needs, not a blind cut). Brand notes are summarised once per brand and version, and the summary is reused.
3. **Cache what repeats.** Put the parts that do not change between calls (system text, brand rules, style notes) first and mark them cacheable where the provider supports it. Check the current Anthropic prompt-caching docs and each provider's docs for how; cite them. Measure the cached share.
4. **No wasted calls.** Every check code can do runs before the agent is asked (numbers, lengths, banned words, copied wording). A retry tells the agent exactly which field failed and why, and sends only what it needs to fix it.
5. **Right-size each role with evidence.** Build a small eval per role in `packages/agents/evals/`: 15 to 30 past inputs from recordings and the demo world, with a grader per role (schema valid, code checks pass, and for judgment roles agreement with the strongest model's answer, measured). Run each role on the strongest model and on cheaper ones the provider layer offers. A role moves to a cheaper model only if it scores within a stated margin; write the table in your report. The writer and the reviewer stay on the strongest model unless the evidence is overwhelming, and the reviewer stays on a different family from the writer. Running evals against real providers costs money: do it only for providers `pnpm studio providers doctor` shows as signed in on this machine, keep each run under a stated budget, and record what it cost.
6. **Budgets per role**, not one budget for every role, set from the measured baseline with headroom, and an alert when a role's average drifts above it.

## Finishing

The usage table before and after on the recorded demo day, the eval table, and the cost of the eval runs. `pnpm check` passes with no network.
