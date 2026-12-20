Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else.

Goal: the operator of Studio, an agent-run video studio, asked one question: "is the end-to-end flow we wanted achieved or not?" Answer it from evidence. You change no file.

You are in a copy of the repo. Git and localhost Postgres do not work in your sandbox; use the embedded database (run commands with `DATABASE_URL=` set empty) and do not report either as a finding.

Read `docs/BRIEF.md` (what was asked for) and `PROGRESS.md` (what is claimed). Then check the code and run what can be run offline: `pnpm check`, `DATABASE_URL= pnpm -s studio help`, `DATABASE_URL= pnpm -s studio research --brand demo`, and any other command the CLI lists.

Answer, in this order, citing a file path or a command you ran for every line:
1. **The flow, stage by stage.** For each of the 11 pipeline stages in the brief: built and reachable from a command, built but not wired into a command, or not built. Then say plainly how far one video can travel today from a single entry point, and where it stops.
2. **Each milestone's "done when"** (M0 to M6): met, partly, or not, with the evidence.
3. **Each non-negotiable rule and each robustness requirement**: enforced in code and tested, enforced but untested, or not yet.
4. **Connecting accounts.** Can the operator log in with YouTube and with Instagram, and can several accounts be connected (one YouTube channel and one Instagram account per brand, several brands)? Say exactly what exists (`packages/publisher`), what is missing to click "connect" and finish the login, and what the operator must supply.
5. **The shortest list of work** that would make the end-to-end flow real offline (dry run), in order.

Be exact and brief. A table per section. Do not pad.
