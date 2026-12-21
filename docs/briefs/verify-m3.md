Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else.

Goal: Studio is an agent-run video studio that will publish to real YouTube and Instagram accounts. You are the independent verifier. Other models wrote this code and its tests. Find out whether the tests really prove what the spec requires, find the cases nobody tested, and try to break the code. You do not fix product code.

You are in a copy of the repo. Git and localhost Postgres do not work in your sandbox; use `pnpm check` (embedded database) and do not report either as a finding. This is the third verification pass. The first two are `docs/reports/verify-m0.md` and `docs/reports/verify-m1.md`; their tests are in the suite as `*.verify.test.ts` and `*.verify2.test.ts`.

## Read first

`docs/BRIEF.md` (the spec: its non-negotiable rules, pipeline stages 4 to 11 and every robustness requirement), `docs/ROBUSTNESS.md` (which test is claimed to prove each requirement), `README.md` sections "State today" and "Known problems", and `docs/guide/how-it-works.md`.

## Scope

Everything merged since the second pass: production (`packages/workflows/src/production`, `packages/render/src/driver`), packaging and review (`packages/workflows/src/review`, the packager and reviewer roles in `packages/agents/src/roles`), publishing through the workflows (`packages/workflows/src/publishing`, `packages/publisher`), the per-video pipeline and `run-day` (`packages/workflows/src/pipeline`), learning (`packages/workflows/src/learning`), the operator commands (`apps/cli/src/commands`), and the dashboard's server actions (`apps/dashboard`). The suite has about 30 tests marked as expected failures; those are known gaps, so do not report them again, but do say if one is mis-described.

## Do

1. Run `pnpm check` and record the result.
2. For every robustness requirement in the brief, take the test `docs/ROBUSTNESS.md` names and judge it by mutation: break the behaviour in the source with one small change, run that test, see whether it goes red, restore, confirm green. A requirement whose mutation stays green has a weak or missing test. Do the same for these rules: nothing publishes without a completed, passing review of the current package; the reviewer sees only the finished video, the package and the sources; a second publish with the same key is refused; `dry_run` cannot reach a live adapter; agents never see a token; a lesson needs 10 videos; the same video never goes to two of our channels.
3. Hunt for what the tests miss. Think like an attacker and like a careless future engineer: an operator command or dashboard action that changes state without `applyVideoEvent` or skips the gate; a path from `run-day` to a publication with no stored review; a retry that publishes twice; a quota or auth error that loops; a held publication that is lost; a kill switch that a queued timer ignores; a render resumed with a stale scene; a package built from an older render; a lesson written from simulated posts into a live brand's notes; a secret in a log, an alert, an agent run or a report. Write each as a real test in a new file named `<topic>.verify3.test.ts` in the package's `test/` folder and run it. A passing test proves the case holds. A failing test is a finding: keep it, with a comment saying what the bug is.
4. Leave the source exactly as you found it apart from your new `*.verify3.test.ts` files.

## Report

In this order: the `pnpm check` result; a table of requirement, covering test, mutation, caught or not, and a verdict of proven, weak or missing; bugs and gaps, most serious first, each with the test that shows it and what the spec says should happen; the verify3 files with pass and fail counts; what you could not verify and why. Be exact, quote paths and line numbers, do not pad.
