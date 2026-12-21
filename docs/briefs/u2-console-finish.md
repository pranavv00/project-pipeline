Goal: the operator opened Studio's dashboard and said, in their words, "wtf is this ui?? make it better ... using design principles and great ui/ux, faster, lighter, easy to use". They were looking at the old dashboard that is still on `main`. A redesign is most of the way built in this worktree, but its author stopped without finishing it, checking it, or showing it to anyone. Finish it to a standard the operator accepts on first look, and prove it with screenshots and measurements.

"Lighter" is read here as lighter in weight: less on each screen and less JavaScript shipped. It is not a request for a light colour theme.

## What you inherit

- Worktree `/Users/apple/Developer/Next Startup/piepline-wt/u1-console-design`, branch `wt/u1-console-design`, about 43 uncommitted files. Work only here.
- The original brief: `docs/briefs/u1-console-design.md`. It names the reference reel and frames, the files that are yours (`apps/dashboard/` and `packages/db/src/dashboard.ts` with its tests) and the rules. It still binds you, except that you now finish all six screens yourself instead of leaving five to later designers.
- The earlier author's log: `docs/reports/u1-console-design.md` in the worktree. Read all of it first. It records every decision, each dependency added and why, what was measured, and two rounds of self-critique. The operator's direction recorded there: "crazy good, not AI-generated, much faster".
- Its production build is being served at http://localhost:3210 from this worktree, on a seeded world of six brands (`apps/dashboard/test/seed-world.ts`). You may stop and restart that server; find it by its working directory. Never touch the server on port 3000: it is the operator's own, on the old code.
- `docs/briefs/common-rules.md` and `docs/BRIEF.md` for the product's rules.

## Do

1. **Find out what state it is in.** Nobody but the author has run anything. Run the typecheck and the dashboard and `packages/db` dashboard tests, build the production bundle, and open every screen. Fix what is broken before improving anything.
2. **Bring in what `main` changed underneath it.** `main` is 28 commits past this branch's base (`b81ca59`) and changed five files this work also changed: `apps/dashboard/src/actions.ts`, `apps/dashboard/src/board.tsx`, `apps/dashboard/test/dashboard.test.ts`, `apps/dashboard/test/dashboard.verify3.test.ts`, `packages/db/src/dashboard.ts`. Those changes are fixes from review rounds (for one, an unsure review can no longer be approved). `git diff b81ca59 main -- <file>` shows each. Carry every one of them into your versions, so nothing main fixed is lost when the lead merges. Do not merge or rebase yourself.
3. **Critique every screen from fresh screenshots, then fix it.** Today, Autopilot, Brain, Styles, Controller, Accounts, the video detail panel and the command palette, each at 1440 by 900 and at 390 by 844. Judge each against these, and say in your report what you changed for each:
   - **One thing first.** Each screen has one job, and the eye lands on it before a word is read. On Today that is what needs the operator.
   - **Less on screen.** Every element earns its place or goes. The lead's own first look at Today: the strip of per-brand time chips under the brand tabs is hard to read (rows of bare times with small coloured dots and a legend to decode them). Find a form that reads at a glance, or cut it down.
   - **Plain words, and no terminal in the interface.** No internal state or hold names. Autopilot currently prints `pnpm studio research --brand <slug>` as an instruction. Where the operator can do the thing from the dashboard, give them a control that goes through the same shared operator helpers the CLI uses; where they cannot, say what will happen and when.
   - **One system.** One spacing scale, one type scale, aligned edges, tabular figures. Nothing styled by hand outside the tokens.
   - **Feedback.** Every action shows its result at once, can be undone, or asks first when it cannot be. Every error says what to do next. Loading, empty, error and stale states exist for every screen.
   - **Readable and reachable.** WCAG AA contrast for all text, including the muted secondary text, which looked faint in the lead's screenshots; make the contrast test cover every text token on every surface it is used on. Visible focus, a complete keyboard path, and motion off under `prefers-reduced-motion`.
4. **Faster and lighter, measured.** With `apps/dashboard/test/perf.ts` on the production build, record for every screen the JavaScript shipped, time to interactive and screen-to-screen time. Say what limits each number. Cut what you can, then set a budget per screen and make a script or test fail when a screen goes over it. Report before and after.
5. **Proof.** Save final screenshots of every screen at both sizes, plus Today's detail panel, its empty state and a held card being decided, under `apps/dashboard/docs/screens/`. Look at each one yourself before you call it done. Leave the production build of your final code running on port 3210 with the seeded world, so the operator can open it.

## Rules

- Operator actions go only through the shared operator helpers the CLI uses. A video's state changes only through `applyVideoEvent`. No token or secret reaches the browser. `PUBLISH_MODE` stays `dry_run`.
- A new dependency needs an exact pin, its licence, and a reason in your report. Prefer removing one.
- Do not commit, push, or touch the main checkout or any other worktree. Leave your changes uncommitted; the lead checks and commits them.
- The machine is loaded by other workers. While you iterate, run only the tests you touch. Run the full `pnpm check` from the worktree root once, at the end; it must pass.

## Report

Put your final message at the top of `docs/reports/u1-console-design.md` in the worktree and return it. In this order: what the operator will notice first; what you changed on each screen and why; the performance table before and after, with what limits each number; the checks you ran and their results; every dependency added or removed; what you carried over from `main`; and what is left undone or unverified. Say plainly what you did not check.

## Direction added by the operator after seeing the redesign

Their words, on 2026-12-21: "i think ui is bit complex make it simple too and crazy ui too all at same time". This outranks polishing what was there.

- **Simple.** Today is rebuilt around the one thing the operator does there: decide what is waiting for them. The next item that needs them comes first, large, with what they need to decide it and the two or three actions. When nothing needs them the screen says so in one line and says what happens next. Ideas, being made, scheduled and posted become a compact summary of the day that opens on demand, not four more columns of cards. The other screens and the rail get the same cut: less by default, detail when asked. All six screens stay reachable.
- **Crazy.** Striking, not busier. The videos are the hero: real frames and covers, large, in 9:16, playing on hover or tap. Confident type, one accent colour, generous space, motion that means something. No gradient washes, glow or glass for their own sake.
- If the two pull apart, simple wins.
- Build the simplified Today as the main line. A second, clearly different take may be built at its own URL so the operator can compare; no more than two. Pick the stronger one and carry it through the other five screens without waiting.
- A bolder look must not ship more JavaScript than the build inherited. Say what the video previews cost.
