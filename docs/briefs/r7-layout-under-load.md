Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Other workers may be running. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: the same video must be laid out the same on a busy machine as on a quiet one. Today it is not, so a busy machine fails good videos, and may also render text that wraps wrongly.

## What happened

On 2026-12-21 the lead ran `pnpm studio run-day --brand demo --approve-held` on `main` while a full test suite was using the CPU. Three topics finished. The fourth stopped in production:

```text
Frame check failed after two repairs. S2 9:16 headline breaks a word across lines ("EXPERIMENT / AL"). Use shorter words on this scene or another component.
```

The lead then sent that same video back to scene planning and produced it again with nothing else running. Same script, same recorded scene plan: `Frame check passed`, first attempt, 80 seconds. The same topic had also passed in an earlier full run on a quieter machine. So what the rule-based frame check measures (how text was broken into lines) changed with machine load.

## Yours

`packages/render/` (how a composition is opened, how fonts are loaded, how text is measured and how frames are captured) and the code that measures text for the frame check, wherever it lives, with their tests. Not yours: what the frame check does with a finding, and how a failed stage is reported (another worker is changing that now).

## Do

1. **Reproduce it on purpose.** Find a way to make the difference appear every time, without relying on other programs happening to run: throttle the browser's CPU through the DevTools protocol, delay font responses, or load the machine deliberately. Record what you used and what you saw.
2. **Find the cause before fixing anything.** Candidates to test, not to assume: text measured before the bundled fonts have loaded, so a fallback font's widths are used; a measurement or wait that times out and carries on; a frame captured before layout has settled; a cache keyed by something that does not include what it should. Say which it was and how you know.
3. **Fix it at the cause.** Whatever the code waits for, it must wait for the right thing and fail loudly when it does not arrive, not carry on with a guess. If a font can be missing at measure time it can be missing at render time: check that the frames of the finished video use the intended fonts under the same conditions, and fix that too if they do not.
4. **Prove it.** A test that fails before your fix and passes after: the same scenes measured and rendered under your reproduction give identical line breaks, identical text boxes and the intended fonts. Put it behind `pnpm test:render` if it needs a browser.
5. **The two repairs.** Both automatic repairs failed on the same word. Say why a repair proposed a headline that could not fit, and whether a repair is told which word broke. Change it only if the change is small and inside your files; otherwise describe what should change and where.

## Finishing

Run `pnpm check` and `pnpm test:render`; both must pass. Then run the lead's scenario yourself: produce the demo brand's TypeScript topic while your reproduction is active, and paste what the frame check printed. Your final message: the cause with evidence, what you changed file by file, the test output, and what you did not check.
