Read `docs/briefs/common-rules.md` before anything else and follow it.

Goal: the offline demo works on real demo topics past production. Today `pnpm studio research --brand demo` approves 4 real topics and `pnpm studio produce` makes a real video for one, but `pnpm studio review --video <id>` on that video ends in `needs_human / stage_failed: Unable to build a valid package`. The packager has a recorded answer only for the planted `review-demo` case, so on any real topic the agent runner raises `AgentUnavailableError`. The reviewer and the performance analyst have the same gap.

## Yours

`packages/agents/src/roles/package-video.ts`, `review-video.ts`, `analyze-performance.ts`, `packages/agents/fixtures/agents/packager/`, `reviewer/`, `performance_analyst/`, their tests under `packages/agents/test/`, and `packages/agents/README.md` if one exists.

Not yours: `packages/workflows` (another worker is building the end-to-end pipeline there) and everything else.

## Build

1. Reproduce the break first, in your worktree, with an empty `DATABASE_URL`: `pnpm studio research --brand demo`, `pnpm studio inbox`, `pnpm studio approve <id>`, `pnpm studio produce --brand demo --video <id>`, `pnpm studio review --video <id>`. Paste what it printed. Find the exact error under the generic message.
2. **Recorded answers for the demo slate.** For each of the 4 topics the demo research approves, record a packager answer and a reviewer answer that match the script the offline writer actually produces for that topic, keyed the way the runner looks them up (`packages/agents/src/runner/fixture-key.ts`; see how `packages/agents/fixtures/agents/analyst/` was recorded for the real slate in commit `8756a69`). The answers must be specific and honest: three title variants that fit the topic, a description that names the script's real sources, hashtags and tags in the brand's language, three distinct thumbnail texts; reviewer scores of 1 to 5 on each of the six checks with a reason per check that refers to this script. Do not write a reviewer answer that passes a script it should fail.
3. **Offline fallback for the packager only**, in the same spirit as `offlineBrief` and `offlineScript`: when no recording exists and the live runner is not configured, build a plain, valid package deterministically from the script (title from the working title, description from the summary and sources). Mark it as a fallback in the returned data so the operator can see it was not written by an agent.
4. **The reviewer must stay fail-closed.** With no recording and no live runner, the review is unavailable and the video goes to `needs_human` and cannot be approved. Do not add a fallback that invents scores. Add a test that proves this.
5. **Performance analyst**: make sure a recorded answer exists for the evidence the 14-day seeded run produces, and that a missing recording leaves no lesson rather than an invented one.
6. Run the five commands from step 1 again for all 4 topics and paste the output. Each should end `reviewed` or in an operator hold with a real, readable reason (the demo brand is on `approve_all`).

## Tests

A test that loads every recorded packager and reviewer answer and validates it against its zod schema; a test that replays the demo slate offline from script to review verdict; the fail-closed reviewer test; the packager fallback test including the fallback marker.
